"""Messages on the screens of the preview, instead of a real push, SMS or call."""

import uuid
from datetime import timedelta

from fastapi import APIRouter
from sqlalchemy import and_, or_, select

from app.api.deps import CurrentUser
from app.clock import utcnow
from app.db import Db
from app.errors import not_found
from app.models import Channel, MessageStatus, Notification, Role
from app.schemas.escalation import CallAnswerIn, MessageOut, NotificationsIn, NotificationsOut
from app.services import dispatch, rate_limit
from app.services.messages import person, send
from app.services.rate_limit import Limit

router = APIRouter(prefix="/api", tags=["messages"])

# An older push is of no use on the screen. It stays in the history of the alarm.
FRESH = timedelta(minutes=10)


@router.get("/me/messages")
async def list_my_messages(db: Db, user: CurrentUser) -> list[MessageOut]:
    """What a phone would show now: a ringing call and pushes that nobody closed, newest first."""
    rows = await db.scalars(
        select(Notification)
        .where(
            Notification.user_id == user.id,
            Notification.seen_at.is_(None),
            or_(
                Notification.status == MessageStatus.RINGING,
                and_(
                    Notification.channel == Channel.PUSH, Notification.sent_at >= utcnow() - FRESH
                ),
            ),
        )
        .order_by(Notification.sent_at.desc(), Notification.created_at.desc())
        .limit(20)
    )
    return [MessageOut.model_validate(row) for row in rows]


@router.post("/me/messages/{message_id}/close", status_code=204)
async def close_message(message_id: uuid.UUID, db: Db, user: CurrentUser) -> None:
    """The user has seen a push."""
    row = await db.get(Notification, message_id)
    if row is None or row.user_id != user.id or row.channel is Channel.CALL:
        raise not_found()
    row.seen_at = row.seen_at or utcnow()
    await db.commit()


@router.post("/simulation/calls/{call_id}/answer", status_code=204)
async def answer_simulated_call(
    call_id: uuid.UUID, body: CallAnswerIn, db: Db, user: CurrentUser
) -> None:
    """Stands in for the called person. The staff may do it for anybody, an owner for themselves."""
    row = await db.get(Notification, call_id)
    if row is None or row.channel is not Channel.CALL:
        raise not_found()
    if user.role is Role.OWNER and row.user_id != user.id:
        raise not_found()
    await dispatch.answer(db, row.id, MessageStatus(body.answer))
    await db.commit()


@router.get("/me/notifications")
async def get_my_notifications(user: CurrentUser) -> NotificationsOut:
    return NotificationsOut.model_validate(user)


@router.patch("/me/notifications")
async def update_my_notifications(
    body: NotificationsIn, db: Db, user: CurrentUser
) -> NotificationsOut:
    """Stands in for the permission that the phone gives to the app."""
    user.push_enabled = body.push_enabled
    await db.commit()
    return NotificationsOut.model_validate(user)


@router.post("/me/test-alarm")
async def send_test_alarm(db: Db, user: CurrentUser) -> NotificationsOut:
    await rate_limit.hit(db, Limit("test-alarm", str(user.id), 10, timedelta(minutes=10)))
    send(
        db,
        Channel.PUSH,
        [person(user)],
        "Probni alarm",
        "Ovako izgleda pravi alarm. Ništa se nije desilo.",
        loud=True,
    )
    user.last_test_alarm_at = utcnow()
    await db.commit()
    return NotificationsOut.model_validate(user)
