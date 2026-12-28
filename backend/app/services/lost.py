"""Lost and stolen pets (chapter 6.4).

Locks are always taken in this order: the pet, its `perimeter_states`, its alarms.
"""

import math
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.errors import ApiError
from app.models import (
    AlarmEventType,
    AlarmResolution,
    AlarmSeverity,
    AlarmType,
    LostKind,
    LostReport,
    Pet,
    PetPositionState,
    PetStatus,
    StateReason,
    User,
)
from app.schemas.common import invalid
from app.schemas.positions import PositionOut
from app.services import alarms
from app.services.perimeter import Standing, last_position, lock_state, worn_device
from app.services.walks import stop

# A search ends with one of these. Anything else would hide that nobody found the pet.
RESOLUTIONS = (AlarmResolution.FOUND, AlarmResolution.FALSE_ALARM, AlarmResolution.OTHER)


async def current(db: AsyncSession, pet_id: uuid.UUID) -> LostReport | None:
    return await db.scalar(
        select(LostReport).where(LostReport.pet_id == pet_id, LostReport.closed_at.is_(None))
    )


async def report(
    db: AsyncSession,
    pet: Pet,
    actor: User,
    *,
    kind: LostKind,
    last_seen_at: datetime | None,
    last_seen_note: str | None,
) -> tuple[LostReport, bool]:
    """`pet` is locked. Returns the report that was already open, if there is one."""
    row = await current(db, pet.id)
    if row:
        return row, False
    now = utcnow()
    if pet.status is not PetStatus.ACTIVE:
        raise ApiError(409, "pet_not_active", "The pet is not active")
    if last_seen_at and last_seen_at > now:
        raise invalid({"last_seen_at": "in_future"})
    row = LostReport(
        pet_id=pet.id,
        kind=kind,
        reported_by=actor,
        reported_at=now,
        last_seen_at=last_seen_at,
        last_seen_note=last_seen_note,
    )
    db.add(row)
    pet.status = PetStatus.LOST
    state = await lock_state(db, pet.id)
    if state:
        # Also ends a pause.
        stop(
            db, state, Standing(PetPositionState.UNKNOWN), StateReason.PET_LOST, changed_by=actor.id
        )
    # From here on there is one alarm, the one about the search.
    for type_, resolution in (
        (AlarmType.PERIMETER_EXIT, AlarmResolution.OTHER),
        (AlarmType.WALK_OVERDUE, AlarmResolution.OTHER),
    ):
        old = await alarms.find_open(db, pet.id, type_)
        if old:
            alarms.add_event(db, old, AlarmEventType.LOST_REPORTED, now, actor_id=actor.id)
            await alarms.close(db, old, now, resolution, actor_id=actor.id)
    device, last = await worn_device(db, pet.id), await last_position(db, pet.id)
    await alarms.open_new(
        db,
        pet.id,
        AlarmType.PET_REPORTED_LOST,
        AlarmSeverity.CRITICAL,
        now,
        actor_id=actor.id,
        device_id=device.id if device else None,
        position_id=last.id if last else None,
        details={"lost_report_id": str(row.id)},
    )
    return row, True


async def close(
    db: AsyncSession, pet: Pet, actor: User, resolution: AlarmResolution, note: str | None
) -> LostReport:
    """`pet` is locked. Closes the report and its alarm, and the perimeter starts from nothing."""
    if resolution not in RESOLUTIONS:
        raise invalid({"resolution": "wrong_resolution"})
    row = await current(db, pet.id)
    if row is None:
        raise ApiError(409, "not_lost", "The pet is not reported as lost")
    now = utcnow()
    row.closed_at, row.closed_by_id = now, actor.id
    pet.status = PetStatus.ACTIVE
    state = await lock_state(db, pet.id)
    if state:
        stop(
            db,
            state,
            Standing(PetPositionState.UNKNOWN),
            StateReason.PET_FOUND,
            changed_by=actor.id,
        )
    alarm = await alarms.find_open(db, pet.id, AlarmType.PET_REPORTED_LOST)
    if alarm:
        await alarms.close(db, alarm, now, resolution, actor_id=actor.id, note=note)
    return row


# --- the way, told in words ------------------------------------------------


@dataclass(frozen=True)
class Stop:
    since: datetime
    until: datetime
    lat: float
    lon: float
    # False: from Wi-Fi or the mobile network.
    exact: bool


def _distance_m(a: Stop, b: PositionOut) -> float:
    """Good enough for a few kilometers."""
    north = (b.lat - a.lat) * 111_195
    east = (b.lon - a.lon) * 111_195 * math.cos(math.radians(a.lat))
    return math.hypot(north, east)


def stops(points: Sequence[PositionOut], *, limit: int, near_m: float = 50) -> list[Stop]:
    """The way as a list of places with the time spent at each, oldest first."""
    found: list[Stop] = []
    for point in points:
        last = found[-1] if found else None
        if last and last.exact == point.is_gps_valid and _distance_m(last, point) <= near_m:
            found[-1] = Stop(last.since, point.time, last.lat, last.lon, last.exact)
        else:
            found.append(Stop(point.time, point.time, point.lat, point.lon, point.is_gps_valid))
    if len(found) <= limit:
        return found
    if near_m > 100_000:
        # Exact and approximate places that alternate cannot be joined. The newest matter most.
        return found[-limit:]
    return stops(points, limit=limit, near_m=near_m * 1.5)


REPORT_BEFORE = timedelta(hours=24)


def period(row: LostReport) -> tuple[datetime, datetime]:
    """What the exported report covers: from a day before the pet was last seen."""
    begin = min(row.reported_at, row.last_seen_at or row.reported_at) - REPORT_BEFORE
    return begin, utcnow()
