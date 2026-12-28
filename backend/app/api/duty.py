"""The schedule of duty shifts (chapter 7.2)."""

import uuid
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import ClientIp, CurrentUser, require
from app.clock import utcnow
from app.db import Db
from app.errors import ApiError, forbidden, not_found
from app.models import DutyShift, Role, User
from app.schemas.common import invalid
from app.schemas.escalation import DutyOut, GapOut, ShiftIn, ShiftOut
from app.services import audit
from app.services.escalation import uncovered
from app.services.permissions import Permission, Scope, scope_for

router = APIRouter(prefix="/api/duty-shifts", tags=["duty"])

Admin = Annotated[User, Depends(require(Permission.SHIFT_MANAGE))]

LOOK_AHEAD = timedelta(days=7)
LONGEST = timedelta(days=7)


@router.get("")
async def list_shifts(db: Db, user: CurrentUser) -> DutyOut:
    scope = scope_for(user.role, Permission.SHIFT_VIEW)
    if scope is Scope.NONE:
        raise forbidden()
    now = utcnow()
    query = select(DutyShift).where(DutyShift.ends_at > now).order_by(DutyShift.starts_at)
    if scope is Scope.OWN:
        query = query.where(DutyShift.user_id == user.id)
    gaps = await uncovered(db, now, now + LOOK_AHEAD) if scope is Scope.ALL else []
    return DutyOut(
        shifts=[ShiftOut.model_validate(shift) for shift in await db.scalars(query)],
        gaps=[GapOut(starts_at=begin, ends_at=end) for begin, end in gaps],
    )


async def _check(db: AsyncSession, body: ShiftIn, shift_id: uuid.UUID | None = None) -> None:
    # Locked, so that two admins cannot add the same shift at the same time.
    worker = await db.scalar(
        select(User).where(User.id == body.user_id).with_for_update(key_share=True)
    )
    if worker is None or worker.role is Role.OWNER or not worker.is_active:
        raise invalid({"user_id": "not_found"})
    if body.ends_at <= body.starts_at:
        raise invalid({"ends_at": "ends_before_start"})
    if body.ends_at <= utcnow():
        raise invalid({"ends_at": "in_past"})
    if body.ends_at - body.starts_at > LONGEST:
        raise invalid({"ends_at": "shift_too_long"})
    same_time = select(DutyShift.id).where(
        DutyShift.user_id == body.user_id,
        DutyShift.starts_at < body.ends_at,
        DutyShift.ends_at > body.starts_at,
        DutyShift.id != (shift_id or uuid.UUID(int=0)),
    )
    if await db.scalar(same_time.limit(1)):
        raise ApiError(409, "shift_overlap", "This person already has a shift at that time")


@router.post("", status_code=201)
async def create_shift(body: ShiftIn, db: Db, admin: Admin, ip: ClientIp) -> ShiftOut:
    await _check(db, body)
    shift = DutyShift(**body.model_dump())
    db.add(shift)
    await db.flush()
    await db.refresh(shift)
    details = {"shift_id": str(shift.id), "user_id": str(shift.user_id)}
    audit.record(db, "shift.created", actor_id=admin.id, ip=ip, details=details)
    await db.commit()
    return ShiftOut.model_validate(shift)


async def _get(db: AsyncSession, shift_id: uuid.UUID) -> DutyShift:
    shift = await db.scalar(
        select(DutyShift).where(DutyShift.id == shift_id).with_for_update(of=DutyShift)
    )
    if shift is None:
        raise not_found()
    return shift


@router.put("/{shift_id}")
async def update_shift(
    shift_id: uuid.UUID, body: ShiftIn, db: Db, admin: Admin, ip: ClientIp
) -> ShiftOut:
    shift = await _get(db, shift_id)
    await _check(db, body, shift.id)
    for key, value in body.model_dump().items():
        setattr(shift, key, value)
    await db.flush()
    await db.refresh(shift)
    details = {"shift_id": str(shift.id), "user_id": str(shift.user_id)}
    audit.record(db, "shift.updated", actor_id=admin.id, ip=ip, details=details)
    await db.commit()
    return ShiftOut.model_validate(shift)


@router.delete("/{shift_id}", status_code=204)
async def delete_shift(shift_id: uuid.UUID, db: Db, admin: Admin, ip: ClientIp) -> None:
    shift = await _get(db, shift_id)
    details = {
        "shift_id": str(shift.id),
        "user_id": str(shift.user_id),
        "starts_at": shift.starts_at.isoformat(),
        "ends_at": shift.ends_at.isoformat(),
    }
    audit.record(db, "shift.deleted", actor_id=admin.id, ip=ip, details=details)
    await db.delete(shift)
    await db.commit()
