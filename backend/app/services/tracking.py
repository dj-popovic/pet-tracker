"""Positions from Traccar into our database (chapter 5), and keeping devices in step with it."""

import asyncio
import enum
import logging
import uuid
from collections.abc import Iterable
from datetime import datetime, timedelta

from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.db import SessionLocal
from app.models import Device, DeviceAssignment, EquipmentStatus, Point, Position, PositionSource
from app.services import perimeter
from app.services.live import notify
from app.services.traccar import Traccar, TraccarDevice, TraccarError, TraccarPosition

logger = logging.getLogger(__name__)

MAX_AHEAD = timedelta(minutes=5)
_KMH_PER_KNOT = 1.852
# How many devices are asked for missed positions at the same time.
_PARALLEL = 8


class Outcome(enum.StrEnum):
    STORED = "stored"
    DUPLICATE = "duplicate"
    UNKNOWN_DEVICE = "unknown_device"
    IN_FUTURE = "in_future"
    NOT_ASSIGNED = "not_assigned"
    BAD_LOCATION = "bad_location"


def _source(position: TraccarPosition) -> PositionSource | None:
    if position.valid:
        return PositionSource.GPS
    network = position.network or {}
    if network.get("wifiAccessPoints"):
        return PositionSource.WIFI
    if network.get("cellTowers"):
        return PositionSource.CELL
    return None


def _battery(position: TraccarPosition) -> int | None:
    level = position.attributes.get("batteryLevel")
    if not isinstance(level, int | float) or not 0 <= level <= 100:
        return None
    return round(level)


async def _worn_at(
    db: AsyncSession, device_id: uuid.UUID, moment: datetime
) -> tuple[uuid.UUID, bool] | None:
    """Whose device it was then: a late position belongs to the pet that wore the device.

    Also says whether that pet still wears it.
    """
    row = await db.execute(
        select(DeviceAssignment.pet_id, DeviceAssignment.returned_at.is_(None))
        .where(
            DeviceAssignment.device_id == device_id,
            DeviceAssignment.assigned_at <= moment,
            or_(DeviceAssignment.returned_at.is_(None), DeviceAssignment.returned_at > moment),
        )
        .order_by(DeviceAssignment.assigned_at.desc())
        .limit(1)
    )
    found = row.one_or_none()
    return (found[0], found[1]) if found else None


async def ingest(db: AsyncSession, traccar_device_id: int, position: TraccarPosition) -> Outcome:
    """Store one position and check the perimeter. Safe to repeat. The caller commits."""
    # Locked, so that two positions of the same device are handled one after the other.
    # `key_share`, here and on every pet, device and user: an alarm that only points to the row
    # must not wait, because its transaction may hold what this one needs next.
    device = await db.scalar(
        select(Device)
        .where(Device.traccar_device_id == traccar_device_id)
        .with_for_update(key_share=True)
    )
    if device is None:
        logger.warning("position of an unknown device", extra={"traccar_id": traccar_device_id})
        return Outcome.UNKNOWN_DEVICE
    now = utcnow()
    if position.fix_time > now + MAX_AHEAD:
        logger.warning("position from the future", extra={"device_id": str(device.id)})
        return Outcome.IN_FUTURE

    # A message without a new place repeats the last one. Its battery level is still new.
    battery = _battery(position)
    if battery is not None and (
        device.last_fix_at is None or position.device_time >= device.last_fix_at
    ):
        device.battery_percent = battery
    device.protocol = position.protocol or device.protocol
    seen = min(position.server_time, now)
    device.last_seen_at = max(device.last_seen_at or seen, seen)

    try:
        location = Point(lat=position.latitude, lon=position.longitude)
    except ValueError:
        return Outcome.BAD_LOCATION
    worn = await _worn_at(db, device.id, position.fix_time)
    if worn is None:
        return Outcome.NOT_ASSIGNED
    pet_id, still_worn = worn
    stored = await db.scalar(
        insert(Position)
        .values(
            device_id=device.id,
            pet_id=pet_id,
            fix_time=position.fix_time,
            received_at=now,
            location=location,
            accuracy_m=position.accuracy or None,
            speed_kmh=(
                None if position.speed is None else round(position.speed * _KMH_PER_KNOT, 1)
            ),
            is_gps_valid=position.valid,
            source=_source(position),
            battery_percent=battery,
            raw=position.model_dump(mode="json", by_alias=True),
        )
        .on_conflict_do_nothing(index_elements=[Position.device_id, Position.fix_time])
        .returning(Position)
    )
    if stored and position.valid:
        device.last_fix_at = max(device.last_fix_at or position.fix_time, position.fix_time)
        if still_worn:
            await perimeter.evaluate(db, stored)
    await notify(db, pet_id)
    return Outcome.STORED if stored else Outcome.DUPLICATE


# --- jobs of the worker ----------------------------------------------------


async def register(db: AsyncSession, traccar: Traccar, device: Device) -> bool:
    """Tell Traccar about the device. Without this Traccar refuses its connection."""
    try:
        device.traccar_device_id = await traccar.register(device.imei, device.imei)
    except TraccarError:
        # Perhaps it is there already, and only the answer was lost.
        try:
            known = {item.unique_id: item.id for item in await traccar.devices()}
        except TraccarError:
            known = {}
        if device.imei not in known:
            logger.warning("device not registered in Traccar", extra={"device_id": str(device.id)})
            return False
        device.traccar_device_id = known[device.imei]
    await db.flush()
    return True


async def sync_devices(traccar: Traccar) -> None:
    """Register what is missing and refresh `last_seen_at`, also without new positions."""
    async with SessionLocal() as db:
        known = {item.unique_id: item for item in await traccar.devices()}
        waiting = await db.scalars(
            select(Device).where(
                Device.traccar_device_id.is_(None), Device.status != EquipmentStatus.RETIRED
            )
        )
        for device in waiting.all():
            found = known.get(device.imei)
            if found:
                device.traccar_device_id = found.id
            else:
                await register(db, traccar, device)
        await _refresh_last_seen(db, known.values())
        await db.commit()


async def _refresh_last_seen(db: AsyncSession, devices: Iterable[TraccarDevice]) -> None:
    now = utcnow()
    for item in devices:
        if item.last_update is None:
            continue
        seen = min(item.last_update, now)
        device_id = await db.scalar(
            update(Device)
            .where(
                Device.traccar_device_id == item.id,
                or_(Device.last_seen_at.is_(None), Device.last_seen_at < seen),
            )
            .values(last_seen_at=seen)
            .returning(Device.id)
        )
        if device_id is None:
            continue
        worn = await _worn_at(db, device_id, now)
        if worn:
            await notify(db, worn[0])


async def catch_up(traccar: Traccar, since: datetime) -> int:
    """Fetch positions that Traccar gave up sending. Returns how many were missing."""
    until = utcnow() + MAX_AHEAD
    async with SessionLocal() as db:
        ids = await db.scalars(
            select(Device.traccar_device_id)
            .join(DeviceAssignment)
            .where(
                Device.traccar_device_id.is_not(None),
                or_(DeviceAssignment.returned_at.is_(None), DeviceAssignment.returned_at > since),
                # Nothing can be missing from a device that was silent the whole time.
                func.coalesce(Device.last_seen_at, until) >= since,
            )
            .distinct()
        )
        devices = [value for value in ids if value is not None]
    limit = asyncio.Semaphore(_PARALLEL)

    async def _one(traccar_id: int) -> int:
        async with limit:
            positions = await traccar.positions(traccar_id, since, until)
            found = 0
            async with SessionLocal() as db:
                known = set(
                    await db.scalars(
                        select(Position.fix_time)
                        .join(Device)
                        .where(Device.traccar_device_id == traccar_id, Position.fix_time >= since)
                    )
                )
                for position in positions:
                    if position.fix_time in known:
                        continue
                    found += await ingest(db, traccar_id, position) is Outcome.STORED
                    # One by one: the same device may be sending right now.
                    await db.commit()
            return found

    missed = sum(await asyncio.gather(*(_one(value) for value in devices)))
    if missed:
        logger.info("missed positions fetched", extra={"count": missed})
    return missed
