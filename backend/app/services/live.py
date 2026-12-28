"""Current positions, and sending them to the open apps and panels.

Postgres LISTEN/NOTIFY carries only the pet's id, from any process. The API process loads the
data and gives each connection what its user may see at that moment.
"""

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable, Iterable, Sequence
from contextlib import suppress
from dataclasses import dataclass, field
from datetime import datetime, timedelta

import psycopg
from sqlalchemy import and_, func, select, true
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.clock import utcnow
from app.config import get_settings
from app.db import SessionLocal
from app.models import (
    DEFAULT_INTERVAL_S,
    Alarm,
    AlarmStatus,
    Device,
    DeviceAssignment,
    Owner,
    Perimeter,
    PerimeterState,
    Pet,
    Position,
    User,
)
from app.schemas.perimeter import AlarmBrief, PauseOut, PerimeterOut
from app.schemas.positions import PositionOut
from app.schemas.tracking import LiveDeviceOut, LiveMessage, LivePetOut
from app.services import photos
from app.services.permissions import Permission, Scope, scope_for

logger = logging.getLogger(__name__)

CHANNEL = "live"
OFFLINE_MIN = timedelta(minutes=30)
STALE_MIN = timedelta(minutes=2)


async def notify(db: AsyncSession, pet_id: uuid.UUID) -> None:
    """Delivered when the transaction commits."""
    await db.execute(select(func.pg_notify(CHANNEL, str(pet_id))))


def _interval(device: Device) -> timedelta:
    return timedelta(seconds=device.report_interval_s or DEFAULT_INTERVAL_S)


def offline_at(device: Device) -> datetime | None:
    if device.last_seen_at is None:
        return None
    return device.last_seen_at + max(OFFLINE_MIN, 3 * _interval(device))


def position_out(position: Position) -> PositionOut:
    return PositionOut(
        time=position.fix_time,
        lat=position.location.lat,
        lon=position.location.lon,
        accuracy_m=position.accuracy_m,
        speed_kmh=position.speed_kmh,
        is_gps_valid=position.is_gps_valid,
        source=position.source,
    )


def _pause_out(state: PerimeterState) -> PauseOut | None:
    reason, since, until = state.pause_reason, state.paused_at, state.planned_resume_at
    if reason is None or since is None or until is None:
        return None
    return PauseOut(reason=reason, since=since, until=until)


def perimeter_out(drawn: Perimeter, state: PerimeterState) -> PerimeterOut:
    return PerimeterOut(
        id=drawn.id,
        name=drawn.name,
        shape=drawn.shape,
        center=drawn.center,
        radius_m=drawn.radius_m,
        points=[] if drawn.center else drawn.geom,
        buffer_m=drawn.buffer_m,
        created_at=drawn.created_at,
        state=state.state,
        pause=_pause_out(state),
        position_state=state.pet_position_state,
    )


async def live_pets(
    db: AsyncSession, *, owner: User | None = None, pet_ids: Iterable[uuid.UUID] | None = None
) -> list[tuple[uuid.UUID, LivePetOut]]:
    """Pets that wear a device now, each with the user it belongs to."""

    def _last(valid: bool) -> type[Position]:
        query = (
            select(Position)
            .where(
                Position.pet_id == DeviceAssignment.pet_id,
                Position.is_gps_valid.is_(valid),
                Position.fix_time >= DeviceAssignment.assigned_at,
            )
            .order_by(Position.fix_time.desc())
            .limit(1)
            .correlate(DeviceAssignment)
            .lateral()
        )
        return aliased(Position, query)

    exact, rough = _last(True), _last(False)
    query = (
        select(DeviceAssignment, exact, rough, Perimeter, PerimeterState)
        .join(Pet, Pet.id == DeviceAssignment.pet_id)
        .join(exact, true(), isouter=True)
        .join(rough, true(), isouter=True)
        .join(
            Perimeter,
            and_(Perimeter.pet_id == DeviceAssignment.pet_id, Perimeter.is_current),
            isouter=True,
        )
        .join(PerimeterState, PerimeterState.pet_id == Perimeter.pet_id, isouter=True)
        .where(DeviceAssignment.returned_at.is_(None))
        .order_by(Pet.name, Pet.id)
        # The device changes all the time, and a session may hold an older copy.
        .execution_options(populate_existing=True)
    )
    if owner is not None:
        query = query.join(Owner, and_(Owner.id == Pet.owner_id, Owner.user_id == owner.id))
    if pet_ids is not None:
        query = query.where(DeviceAssignment.pet_id.in_(list(pet_ids)))
    rows = (await db.execute(query)).all()
    alarms: dict[uuid.UUID, list[Alarm]] = {}
    for alarm in await db.scalars(
        select(Alarm)
        .where(
            Alarm.pet_id.in_([assignment.pet_id for assignment, *_ in rows]),
            Alarm.status != AlarmStatus.RESOLVED,
        )
        .order_by(Alarm.opened_at)
        .execution_options(populate_existing=True)
    ):
        alarms.setdefault(alarm.pet_id, []).append(alarm)
    result = []
    for assignment, position, approximate, drawn, state in rows:
        pet = _live_out(assignment, position, approximate)
        if drawn and state:
            pet.perimeter = perimeter_out(drawn, state)
        pet.alarms = [
            AlarmBrief.model_validate(alarm, from_attributes=True)
            for alarm in alarms.get(assignment.pet_id, [])
        ]
        result.append((assignment.pet.owner.user_id, pet))
    return result


def _live_out(
    assignment: DeviceAssignment, position: Position | None, approximate: Position | None
) -> LivePetOut:
    pet, device, user = assignment.pet, assignment.device, assignment.pet.owner.user
    primary = next((photo for photo in pet.photos if photo.is_primary), None)
    if approximate and position and approximate.fix_time <= position.fix_time:
        approximate = None
    return LivePetOut(
        pet_id=pet.id,
        name=pet.name,
        species=pet.species,
        status=pet.status,
        microchip_number=pet.microchip_number,
        photo=photos.photo_out(primary) if primary else None,
        owner_name=f"{user.first_name} {user.last_name}",
        owner_phone=user.phone or "",
        residence=pet.residence_location,
        device=LiveDeviceOut(
            id=device.id,
            imei=device.imei,
            model=device.model,
            collar_type=assignment.collar.type if assignment.collar else None,
            battery_percent=device.battery_percent,
            last_seen_at=device.last_seen_at,
            offline_at=offline_at(device),
            can_locate=device.supports_interval_command,
        ),
        position=position_out(position) if position else None,
        stale_at=(position.fix_time + max(STALE_MIN, 3 * _interval(device)) if position else None),
        approximate=position_out(approximate) if approximate else None,
        perimeter=None,
        alarms=[],
    )


# --- open connections ------------------------------------------------------

# Returns the user if the login is still valid.
CheckLogin = Callable[[AsyncSession], Awaitable[User | None]]


@dataclass(eq=False)
class Connection:
    check_login: CheckLogin
    # `None` tells the socket to close, because the login has ended.
    queue: asyncio.Queue[LiveMessage | None] = field(
        default_factory=lambda: asyncio.Queue(maxsize=100)
    )

    def put(self, message: LiveMessage | None) -> None:
        if self.queue.full():
            # Too slow to follow. A fresh start is better than old positions.
            while not self.queue.empty():
                self.queue.get_nowait()
            message = message and LiveMessage(type="reload", server_time=utcnow())
        self.queue.put_nowait(message)


class Hub:
    """One per API process. It listens only while somebody is connected."""

    # Changes that come close together are sent together.
    GATHER_SECONDS = 0.2

    def __init__(self) -> None:
        self._connections: set[Connection] = set()
        self._changed: set[uuid.UUID] = set()
        self._wake = asyncio.Event()
        self._tasks: list[asyncio.Task[None]] = []
        self._listening = asyncio.Event()

    async def add(self, connection: Connection) -> None:
        self._connections.add(connection)
        if not self._tasks:
            self._tasks = [asyncio.create_task(self._listen()), asyncio.create_task(self._send())]
        # Otherwise a change could slip between the first loading and the listening.
        with suppress(TimeoutError):
            await asyncio.wait_for(self._listening.wait(), 5)

    async def remove(self, connection: Connection) -> None:
        self._connections.discard(connection)
        if not self._connections:
            await self.close()

    async def close(self) -> None:
        tasks, self._tasks = self._tasks, []
        self._listening.clear()
        self._changed.clear()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def _listen(self) -> None:
        first = True
        dsn = make_url(get_settings().database_url).set(drivername="postgresql")
        while True:
            try:
                async with await psycopg.AsyncConnection.connect(
                    dsn.render_as_string(hide_password=False),
                    autocommit=True,
                    # So that a dead connection is noticed.
                    keepalives_idle=15,
                    keepalives_interval=5,
                    keepalives_count=3,
                ) as connection:
                    await connection.execute(f"LISTEN {CHANNEL}")
                    self._listening.set()
                    if not first:
                        # Whatever happened while nobody listened is unknown.
                        self._broadcast(LiveMessage(type="reload", server_time=utcnow()))
                    first = False
                    async for note in connection.notifies():
                        self._changed.add(uuid.UUID(note.payload))
                        self._wake.set()
            except (psycopg.Error, OSError):
                logger.exception("live updates: listening failed")
            self._listening.clear()
            await asyncio.sleep(2)

    def _broadcast(self, message: LiveMessage) -> None:
        for connection in self._connections:
            connection.put(message)

    async def _send(self) -> None:
        while True:
            await self._wake.wait()
            await asyncio.sleep(self.GATHER_SECONDS)
            self._wake.clear()
            changed, self._changed = self._changed, set()
            try:
                await self._deliver(changed)
            except Exception:
                logger.exception("live updates: sending failed")
                self._broadcast(LiveMessage(type="reload", server_time=utcnow()))

    async def _deliver(self, changed: set[uuid.UUID]) -> None:
        async with SessionLocal() as db:
            pets = await live_pets(db, pet_ids=changed)
            gone = changed - {pet.pet_id for _, pet in pets}
            rows = await db.execute(
                select(Pet.id, Owner.user_id).join(Owner).where(Pet.id.in_(gone))
            )
            owners = {pet_id: owner_id for pet_id, owner_id in rows}
            for connection in list(self._connections):
                # Checked for every message: the login may have ended, or the role changed.
                user = await connection.check_login(db)
                if user is None:
                    connection.put(None)
                    continue
                message = LiveMessage(
                    type="pets",
                    server_time=utcnow(),
                    pets=[pet for owner_id, pet in pets if _may_see(user, owner_id)],
                    removed=[pet for pet, owner_id in owners.items() if _may_see(user, owner_id)],
                )
                if message.pets or message.removed:
                    connection.put(message)


def _may_see(user: User, owner_user_id: uuid.UUID) -> bool:
    scope = scope_for(user.role, Permission.LIVE_LOCATION_VIEW)
    return scope is Scope.ALL or (scope is Scope.OWN and owner_user_id == user.id)


def visible(user: User, pets: Sequence[tuple[uuid.UUID, LivePetOut]]) -> list[LivePetOut]:
    return [pet for owner_id, pet in pets if _may_see(user, owner_id)]


hub = Hub()
