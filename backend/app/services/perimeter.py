"""Is the pet where it may be? The algorithm of chapter 6.2.

`classify` and `next_standing` are the rules themselves, without a database. Everything that
changes `perimeter_states` first locks the pet's row, so that two positions, or a position and
the worker, are never looked at at the same time.
"""

import enum
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.db import SessionLocal
from app.models import (
    DEFAULT_INTERVAL_S,
    Alarm,
    AlarmResolution,
    AlarmStatus,
    AlarmType,
    AppSetting,
    Device,
    DeviceAssignment,
    Perimeter,
    PerimeterMode,
    PerimeterShape,
    PerimeterState,
    PerimeterStateLog,
    Pet,
    PetPositionState,
    PetStatus,
    Point,
    Position,
    StateReason,
)
from app.services import alarms
from app.services.live import notify
from app.services.traccar import Traccar, TraccarError

logger = logging.getLogger(__name__)

_S = PetPositionState


# --- the rules -------------------------------------------------------------


class Rules(BaseModel):
    """Defaults. A row `perimeter.<name>` in `app_settings` replaces one."""

    model_config = ConfigDict(frozen=True, extra="ignore")

    buffer_m: float = Field(default=15, ge=0, le=100)
    # For a device that does not say how accurate the place is.
    unknown_accuracy_m: float = Field(default=15, ge=0, le=100)
    # A worse accuracy than this cannot hide an escape.
    max_accuracy_m: float = Field(default=30, ge=0, le=200)
    suspect_minutes: float = Field(default=3, gt=0, le=60)
    close_after_minutes: float = Field(default=10, gt=0, le=1440)
    # How often a collar sends while the pet may be out.
    fast_interval_s: int = Field(default=10, ge=5, le=300)
    # A place older than this does not say where the pet is when a walk ends.
    known_minutes: float = Field(default=10, gt=0, le=1440)
    # How long an owner may leave the question about an overdue walk without an answer.
    overdue_minutes: float = Field(default=30, gt=0, le=1440)
    max_pause_hours: float = Field(default=12, gt=0, le=168)


async def load_rules(db: AsyncSession) -> Rules:
    prefix = "perimeter."
    rows = await db.execute(
        select(AppSetting.key, AppSetting.value).where(AppSetting.key.startswith(prefix))
    )
    try:
        return Rules.model_validate({key.removeprefix(prefix): value for key, value in rows})
    except ValidationError as exc:
        # Guarding with the defaults is better than not guarding.
        logger.error("wrong settings", extra={"fields": [e["loc"] for e in exc.errors()]})
        return Rules()


class Vote(enum.Enum):
    INSIDE = enum.auto()
    BORDER = enum.auto()
    OUTSIDE = enum.auto()


def classify(distance_m: float, accuracy_m: float | None, buffer_m: float, rules: Rules) -> Vote:
    """`distance_m` is from the perimeter, and 0 inside it."""
    if distance_m <= 0:
        return Vote.INSIDE
    accuracy = accuracy_m if accuracy_m and accuracy_m > 0 else rules.unknown_accuracy_m
    margin = buffer_m + min(accuracy, rules.max_accuracy_m)
    return Vote.BORDER if distance_m <= margin else Vote.OUTSIDE


@dataclass(frozen=True)
class Standing:
    position: PetPositionState
    outside: int = 0
    inside: int = 0


def next_standing(now: Standing, vote: Vote, *, quiet: bool) -> Standing:
    """`quiet`: follow the pet without suspecting an escape."""
    if vote is Vote.BORDER:
        return now
    if vote is Vote.INSIDE:
        votes = now.inside + 1
        back = now.position is not _S.OUTSIDE or votes >= 2
        return Standing(_S.INSIDE if back else _S.OUTSIDE, 0, votes)
    votes = now.outside + 1
    if now.position is _S.OUTSIDE or votes >= 2:
        return Standing(_S.OUTSIDE, votes, 0)
    return Standing(now.position if quiet else _S.SUSPECT, votes, 0)


# --- a new position --------------------------------------------------------


async def lock_state(db: AsyncSession, pet_id: uuid.UUID) -> PerimeterState | None:
    """Empty for a pet without a perimeter."""
    return await db.scalar(
        select(PerimeterState)
        .where(PerimeterState.pet_id == pet_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def move(
    db: AsyncSession,
    state: PerimeterState,
    to: Standing,
    reason: StateReason,
    *,
    mode: PerimeterMode | None = None,
    changed_by: uuid.UUID | None = None,
) -> bool:
    """Returns whether the state changed, and not only the votes."""
    before, mode_before = state.pet_position_state, state.state
    mode = mode or mode_before
    state.outside_votes, state.inside_votes = to.outside, to.inside
    if to.position is before and mode is mode_before:
        return False
    now = utcnow()
    state.state, state.pet_position_state = mode, to.position
    state.suspect_since = now if to.position is _S.SUSPECT else None
    db.add(
        PerimeterStateLog(
            pet_id=state.pet_id,
            at=now,
            changed_by_id=changed_by,
            from_state=mode_before,
            to_state=mode,
            from_position_state=before,
            to_position_state=to.position,
            reason=reason,
        )
    )
    return True


async def reset(
    db: AsyncSession,
    state: PerimeterState,
    reason: StateReason,
    *,
    changed_by: uuid.UUID | None = None,
) -> None:
    """Forget where the pet was. The next positions decide."""
    move(db, state, Standing(_S.UNKNOWN), reason, changed_by=changed_by)


async def _measure(db: AsyncSession, position: Position) -> tuple[Perimeter, float] | None:
    """The current perimeter and how far from it the position is, in meters."""
    location = select(Position.location).where(Position.id == position.id).scalar_subquery()
    row = (
        await db.execute(
            select(Perimeter, func.ST_Distance(Perimeter.geom, location)).where(
                Perimeter.pet_id == position.pet_id, Perimeter.is_current
            )
        )
    ).one_or_none()
    return (row[0], row[1]) if row else None


def _details(measured: tuple[Perimeter, float] | None) -> dict[str, Any]:
    if measured is None:
        return {}
    drawn, distance_m = measured
    return {"distance_m": round(distance_m), "perimeter_id": str(drawn.id)}


async def evaluate(db: AsyncSession, position: Position) -> None:
    """Look at one stored position of the collar that the pet wears now. The caller commits."""
    state = await lock_state(db, position.pet_id)
    if state is None or not position.is_gps_valid:
        return
    if state.last_evaluated_fix_at and position.fix_time <= state.last_evaluated_fix_at:
        return
    measured = await _measure(db, position)
    if measured is None:
        return
    drawn, distance_m = measured
    now = utcnow()
    # A clock that is a few minutes fast must not hide the positions that follow.
    state.last_evaluated_fix_at = min(position.fix_time, now)

    # During a search nobody needs to be told that the pet is out.
    lost = await db.scalar(select(Pet.status).where(Pet.id == state.pet_id)) is PetStatus.LOST
    quiet = lost or state.state is PerimeterMode.PAUSED
    vote = classify(distance_m, position.accuracy_m, drawn.buffer_m, await load_rules(db))
    before = state.pet_position_state
    current = Standing(before, state.outside_votes, state.inside_votes)
    changed = move(db, state, next_standing(current, vote, quiet=quiet), StateReason.POSITION)
    if quiet:
        return
    after = state.pet_position_state
    if changed and after is _S.OUTSIDE:
        await alarms.open_exit(
            db,
            position.pet_id,
            now,
            confirmed=True,
            device_id=position.device_id,
            position_id=position.id,
            details=_details(measured),
        )
    elif changed and after is _S.INSIDE:
        await alarms.mark_returned(db, position.pet_id, now)
    elif vote is Vote.OUTSIDE and before is _S.OUTSIDE:
        await alarms.confirm_exit(db, position.pet_id, now)


# --- jobs of the worker ----------------------------------------------------


def _suspect_limit(device: Device | None, rules: Rules) -> timedelta:
    limit = timedelta(minutes=rules.suspect_minutes)
    if device is None or device.supports_interval_command:
        return limit
    # It cannot be asked to hurry, so its next position may simply not be due yet.
    interval = timedelta(seconds=device.report_interval_s or DEFAULT_INTERVAL_S)
    return max(limit, 1.5 * interval)


async def worn_device(db: AsyncSession, pet_id: uuid.UUID) -> Device | None:
    return await db.scalar(
        select(Device)
        .join(DeviceAssignment)
        .where(DeviceAssignment.pet_id == pet_id, DeviceAssignment.returned_at.is_(None))
    )


async def last_position(db: AsyncSession, pet_id: uuid.UUID) -> Position | None:
    return await db.scalar(
        select(Position)
        .where(Position.pet_id == pet_id, Position.is_gps_valid)
        .order_by(Position.fix_time.desc())
        .limit(1)
    )


async def _give_up_waiting(db: AsyncSession, pet_id: uuid.UUID, rules: Rules) -> None:
    """A lost signal must not hide an escape."""
    state = await lock_state(db, pet_id)
    if (
        state is None
        or state.state is PerimeterMode.PAUSED
        or state.pet_position_state is not _S.SUSPECT
        or state.suspect_since is None
    ):
        return
    device = await worn_device(db, pet_id)
    now = utcnow()
    if now - state.suspect_since < _suspect_limit(device, rules):
        return
    last = await last_position(db, pet_id)
    move(db, state, Standing(_S.OUTSIDE, state.outside_votes), StateReason.TIME_LIMIT)
    await alarms.open_exit(
        db,
        pet_id,
        now,
        confirmed=False,
        device_id=device.id if device else None,
        position_id=last.id if last else None,
        details=_details(await _measure(db, last) if last else None),
    )
    await notify(db, pet_id)


async def _close_returned(db: AsyncSession, pet_id: uuid.UUID, rules: Rules) -> None:
    state = await lock_state(db, pet_id)
    alarm = await alarms.find_open(db, pet_id, AlarmType.PERIMETER_EXIT)
    now = utcnow()
    if (
        state is None
        or state.pet_position_state is not _S.INSIDE
        or alarm is None
        or alarm.returned_at is None
        or now - alarm.returned_at < timedelta(minutes=rules.close_after_minutes)
    ):
        return
    alarms.close(db, alarm, now, AlarmResolution.RETURNED)
    await notify(db, pet_id)


async def sweep() -> None:
    """What happens because time passes. Safe to run from several places at once."""
    async with SessionLocal() as db:
        rules = await load_rules(db)
        now = utcnow()
        waiting = list(
            await db.scalars(
                select(PerimeterState.pet_id).where(
                    PerimeterState.state == PerimeterMode.ARMED,
                    PerimeterState.suspect_since <= now - timedelta(minutes=rules.suspect_minutes),
                )
            )
        )
        returned = list(
            await db.scalars(
                select(Alarm.pet_id).where(
                    Alarm.type == AlarmType.PERIMETER_EXIT,
                    Alarm.status != AlarmStatus.RESOLVED,
                    Alarm.returned_at <= now - timedelta(minutes=rules.close_after_minutes),
                )
            )
        )
        await db.rollback()
        # Each pet on its own, so that locks are short.
        for pet_id in waiting:
            await _give_up_waiting(db, pet_id, rules)
            await db.commit()
        for pet_id in returned:
            await _close_returned(db, pet_id, rules)
            await db.commit()


class Pace:
    """Asks collars to send more often while the pet may be out, and then to slow down again."""

    RETRY = timedelta(minutes=1)

    def __init__(self) -> None:
        self._refused: dict[uuid.UUID, datetime] = {}

    async def run(self, traccar: Traccar) -> None:
        now = utcnow()
        self._refused = {
            device_id: at for device_id, at in self._refused.items() if now - at < self.RETRY
        }
        async with SessionLocal() as db:
            rules = await load_rules(db)
            usual = func.coalesce(Device.report_interval_s, DEFAULT_INTERVAL_S)
            hurry = or_(
                Pet.status == PetStatus.LOST,
                and_(
                    PerimeterState.state == PerimeterMode.ARMED,
                    PerimeterState.pet_position_state.in_((_S.SUSPECT, _S.OUTSIDE)),
                ),
            )
            wanted = case((hurry, func.least(usual, rules.fast_interval_s)), else_=usual)
            rows = await db.execute(
                select(Device.id, Device.traccar_device_id, wanted)
                .join(
                    DeviceAssignment,
                    and_(
                        DeviceAssignment.device_id == Device.id,
                        DeviceAssignment.returned_at.is_(None),
                    ),
                    isouter=True,
                )
                .join(Pet, Pet.id == DeviceAssignment.pet_id, isouter=True)
                .join(
                    PerimeterState, PerimeterState.pet_id == DeviceAssignment.pet_id, isouter=True
                )
                .where(
                    Device.supports_interval_command,
                    Device.traccar_device_id.is_not(None),
                    # Never asked means that it sends in its usual way.
                    func.coalesce(Device.asked_interval_s, usual) != wanted,
                )
            )
            for device_id, traccar_id, seconds in rows.all():
                if device_id in self._refused or traccar_id is None:
                    continue
                try:
                    await traccar.set_interval(traccar_id, seconds)
                except TraccarError:
                    self._refused[device_id] = now
                    logger.warning("interval not set", extra={"device_id": str(device_id)})
                    continue
                device = await db.get(Device, device_id)
                if device:
                    device.asked_interval_s = seconds
                await db.commit()


# --- drawing ---------------------------------------------------------------


async def ensure_state(db: AsyncSession, pet_id: uuid.UUID) -> PerimeterState:
    """The pet's row, locked."""
    await db.execute(
        insert(PerimeterState)
        .values(pet_id=pet_id)
        .on_conflict_do_nothing(index_elements=[PerimeterState.pet_id])
    )
    state = await lock_state(db, pet_id)
    if state is None:
        raise RuntimeError("the row was just added")
    return state


async def draw(
    db: AsyncSession,
    pet_id: uuid.UUID,
    *,
    name: str,
    shape: PerimeterShape,
    geom: Any,
    buffer_m: float,
    created_by: uuid.UUID,
    center: Point | None = None,
    radius_m: float | None = None,
) -> tuple[Perimeter, PerimeterState]:
    """A new version. The old one stays in the history."""
    state = await ensure_state(db, pet_id)
    old = await current(db, pet_id)
    if old:
        old.is_current = False
        await db.flush()
    drawn = Perimeter(
        pet_id=pet_id,
        name=name,
        shape=shape,
        geom=geom,
        center=center,
        radius_m=radius_m,
        buffer_m=buffer_m,
        is_current=True,
        created_by_id=created_by,
    )
    db.add(drawn)
    # A pet that is out stays out until its next positions say otherwise.
    state.inside_votes = 0
    await db.flush()
    await db.refresh(drawn)
    return drawn, state


async def draw_circle(
    db: AsyncSession,
    pet_id: uuid.UUID,
    *,
    name: str,
    center: Point,
    radius_m: float,
    buffer_m: float,
    created_by: uuid.UUID,
) -> tuple[Perimeter, PerimeterState]:
    # 128 corners: at most a few centimeters from a true circle of 100 m.
    place = func.ST_GeogFromText(f"POINT({center.lon} {center.lat})")
    return await draw(
        db,
        pet_id,
        name=name,
        shape=PerimeterShape.CIRCLE,
        geom=func.ST_Buffer(place, radius_m, "quad_segs=32"),
        center=center,
        radius_m=radius_m,
        buffer_m=buffer_m,
        created_by=created_by,
    )


async def current(db: AsyncSession, pet_id: uuid.UUID) -> Perimeter | None:
    return await db.scalar(
        select(Perimeter).where(Perimeter.pet_id == pet_id, Perimeter.is_current)
    )
