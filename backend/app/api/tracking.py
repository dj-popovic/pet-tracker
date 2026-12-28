"""Where the pets are: now, live over a WebSocket, and in the past."""

import asyncio
import logging
import uuid
from contextlib import suppress
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Query, Request, WebSocket, WebSocketDisconnect
from pydantic import AwareDatetime, BaseModel, ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import SESSION_COOKIE, ClientIp, CurrentUser
from app.clock import utcnow
from app.config import get_settings
from app.db import Db, SessionLocal
from app.errors import ApiError, not_authenticated, not_found
from app.models import Device, DeviceAssignment, Pet, Position, Role, User
from app.schemas.common import invalid
from app.schemas.tracking import HistoryOut, LiveMessage, LiveOut
from app.services import audit, auth, rate_limit
from app.services.live import Connection, hub, live_pets, position_out, visible
from app.services.permissions import Permission, ensure_access
from app.services.secrets import same
from app.services.traccar import ForwardedPosition, TraccarDep, TraccarError
from app.services.tracking import ingest

router = APIRouter(prefix="/api", tags=["tracking"])
internal = APIRouter(prefix="/internal", include_in_schema=False)
logger = logging.getLogger(__name__)

OWNER_HISTORY = timedelta(days=30)
# 31 days in Belgrade. In October one of them has 25 hours.
MAX_PERIOD = timedelta(days=31, hours=1)
MAX_POINTS = 5000
LOGIN_TIMEOUT_S = 10
PING_EVERY_S = 20


async def _pet(db: AsyncSession, pet_id: uuid.UUID, user: User, permission: Permission) -> Pet:
    pet = await db.get(Pet, pet_id)
    if pet is None:
        raise not_found()
    ensure_access(user.role, user.id, permission, resource_owner_id=pet.owner.user_id)
    return pet


@router.get("/live/positions")
async def get_live_positions(db: Db, user: CurrentUser) -> LiveOut:
    """Pets that wear a device now. Staff get all of them, an owner only their own."""
    pets = await live_pets(db, owner=user if user.role is Role.OWNER else None)
    return LiveOut(server_time=utcnow(), pets=visible(user, pets))


@router.get("/pets/{pet_id}/positions")
async def list_positions(
    pet_id: uuid.UUID,
    db: Db,
    user: CurrentUser,
    ip: ClientIp,
    since: Annotated[AwareDatetime, Query(alias="from")],
    until: Annotated[AwareDatetime, Query(alias="to")],
) -> HistoryOut:
    """Oldest first. A long period is thinned out evenly."""
    pet = await _pet(db, pet_id, user, Permission.HISTORY_VIEW)
    if until <= since:
        raise invalid({"to": "before_start"})
    if until - since > MAX_PERIOD:
        raise invalid({"from": "period_too_long"})
    if user.role is Role.OWNER:
        since = max(since, utcnow() - OWNER_HISTORY)

    period = (Position.pet_id == pet.id, Position.fix_time >= since, Position.fix_time < until)
    total = await db.scalar(select(func.count()).select_from(Position).where(*period)) or 0
    step = -(-total // MAX_POINTS) or 1
    number = func.row_number().over(order_by=Position.fix_time.desc()).label("number")
    numbered = select(Position.id, number).where(*period).subquery()
    rows = await db.scalars(
        select(Position)
        .join(numbered, numbered.c.id == Position.id)
        # Counted from the newest, so that the last place is always there.
        .where((numbered.c.number - 1) % step == 0)
        .order_by(Position.fix_time)
    )
    details = {"pet_id": str(pet.id), "from": since.isoformat(), "to": until.isoformat()}
    audit.record(db, "history.viewed", actor_id=user.id, ip=ip, details=details)
    points = [position_out(row) for row in rows]
    await db.commit()
    return HistoryOut(points=points, total=total)


@router.post("/pets/{pet_id}/locate-now", status_code=202)
async def locate_now(pet_id: uuid.UUID, db: Db, user: CurrentUser, traccar: TraccarDep) -> None:
    """Ask the collar for a new position. It arrives like any other, over the live channel."""
    pet = await _pet(db, pet_id, user, Permission.LIVE_LOCATION_VIEW)
    device = await db.scalar(
        select(Device)
        .join(DeviceAssignment)
        .where(DeviceAssignment.pet_id == pet.id, DeviceAssignment.returned_at.is_(None))
    )
    if device is None:
        raise ApiError(409, "no_device", "The pet does not wear a device")
    if not device.supports_interval_command or device.traccar_device_id is None:
        raise ApiError(409, "locate_not_supported", "The device cannot be asked")
    try:
        limit = rate_limit.Limit("locate", str(pet.id), 1, timedelta(minutes=1))
        await rate_limit.hit(db, limit)
    except ApiError as exc:
        raise ApiError(429, "locate_too_soon", "Once a minute", headers=exc.headers) from None
    try:
        await traccar.locate(device.traccar_device_id)
    except TraccarError:
        # It did not count.
        await rate_limit.reset(db, limit)
        await db.commit()
        raise ApiError(502, "locate_failed", "The collar did not accept the command") from None


# --- live ------------------------------------------------------------------


class _Login(BaseModel):
    """The first message. The app sends its access token.

    The panel is logged in by its cookie, which a browser also sends from a page of another site.
    Only our own page can read the CSRF token.
    """

    access_token: str | None = None
    csrf_token: str = ""


async def _login(socket: WebSocket) -> Connection | None:
    try:
        text = await asyncio.wait_for(socket.receive_text(), LOGIN_TIMEOUT_S)
        login = _Login.model_validate_json(text)
    except (TimeoutError, ValidationError, KeyError):
        return None
    if token := login.access_token:
        return Connection(lambda db: auth.user_from_access_token(db, token))
    cookie = socket.cookies.get(SESSION_COOKIE)
    if cookie and same(login.csrf_token, auth.csrf_token(cookie)):
        return Connection(lambda db: auth.user_from_panel_session(db, cookie, touch=False))
    return None


async def _until_closed(socket: WebSocket) -> None:
    # Nothing is expected from the client. Reading is how its leaving is noticed.
    while True:
        await socket.receive_text()


async def _send_all(socket: WebSocket, connection: Connection) -> None:
    while True:
        try:
            message = await asyncio.wait_for(connection.queue.get(), PING_EVERY_S)
        except TimeoutError:
            async with SessionLocal() as db:
                if await connection.check_login(db) is None:
                    return
            # A browser cannot see protocol pings. By these it knows that the link is alive.
            message = LiveMessage(type="ping", server_time=utcnow())
        if message is None:
            return
        await socket.send_text(message.model_dump_json())


LOGIN_ENDED = 4401


@router.websocket("/ws/live")
async def live(socket: WebSocket) -> None:
    await socket.accept()
    connection = None
    with suppress(WebSocketDisconnect):
        connection = await _login(socket)
        async with SessionLocal() as db:
            user = await connection.check_login(db) if connection else None
        if connection is None or user is None:
            await socket.close(LOGIN_ENDED)
            return
        tasks: list[asyncio.Task[None]] = []
        try:
            await hub.add(connection)
            # The client now loads /live/positions. Everything after this moment is sent.
            connection.put(LiveMessage(type="ready", server_time=utcnow()))
            tasks = [
                asyncio.create_task(_until_closed(socket)),
                asyncio.create_task(_send_all(socket, connection)),
            ]
            reading, sending = tasks
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            if sending.done() and not reading.done() and sending.exception() is None:
                await socket.close(LOGIN_ENDED)
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await hub.remove(connection)


# --- from Traccar ----------------------------------------------------------


@internal.post("/traccar/positions", status_code=204)
async def receive_position(request: Request, db: Db) -> None:
    """Any answer except 2xx makes Traccar send the position again."""
    expected = f"Bearer {get_settings().traccar_forward_token}"
    if not same(request.headers.get("authorization", ""), expected):
        raise not_authenticated()
    try:
        body = ForwardedPosition.model_validate_json(await request.body())
    except ValidationError as exc:
        # Repeating would not help. Only the field names: the rest is somebody's location.
        logger.error("unreadable position", extra={"fields": [e["loc"] for e in exc.errors()]})
        return
    await ingest(db, body.device.id, body.position)
    await db.commit()
