"""Collars that stopped reporting or have a weak battery (chapter 7)."""

import uuid

from sqlalchemy import exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.db import SessionLocal
from app.models import (
    Alarm,
    AlarmEventType,
    AlarmResolution,
    AlarmSeverity,
    AlarmStatus,
    AlarmType,
    Device,
    DeviceAssignment,
    PerimeterMode,
    PerimeterState,
    Pet,
    PetPositionState,
    PetStatus,
)
from app.services import alarms, escalation
from app.services.live import OFFLINE_MIN, notify, offline_at
from app.services.perimeter import last_position, lock_state

LOW_PERCENT = 20
EMPTY_PERCENT = 10
# Above this it was charged. A reading that jumps around a limit does not count.
CHARGED_PERCENT = 25

_WATCHED = (AlarmType.DEVICE_OFFLINE, AlarmType.LOW_BATTERY)


async def _worn(db: AsyncSession, pet_id: uuid.UUID) -> tuple[Pet | None, Device | None]:
    """The pet, locked, and the collar it wears."""
    pet = await db.scalar(
        select(Pet)
        .where(Pet.id == pet_id)
        .with_for_update(of=Pet, key_share=True)
        .execution_options(populate_existing=True)
    )
    if pet is None:
        return None, None
    device = await db.scalar(
        select(Device)
        .join(DeviceAssignment)
        .where(DeviceAssignment.pet_id == pet_id, DeviceAssignment.returned_at.is_(None))
        .with_for_update(of=Device, key_share=True)
        .execution_options(populate_existing=True)
    )
    return pet, device


async def _close(db: AsyncSession, pet_id: uuid.UUID, type_: AlarmType, note: str) -> bool:
    alarm = await alarms.find_open(db, pet_id, type_)
    if alarm is None:
        return False
    await alarms.close(db, alarm, utcnow(), AlarmResolution.OTHER, note=note)
    return True


async def _raise(db: AsyncSession, alarm: Alarm, severity: AlarmSeverity, note: str) -> None:
    alarm.severity = severity
    alarms.add_event(db, alarm, AlarmEventType.RAISED, utcnow(), note=note)


async def _silence(
    db: AsyncSession, pet: Pet, device: Device, state: PerimeterState | None
) -> bool:
    now, limit = utcnow(), offline_at(device)
    if limit is None or limit > now or device.last_seen_at is None:
        return await _close(db, pet.id, AlarmType.DEVICE_OFFLINE, "Ogrlica se ponovo javila.")
    is_out = (
        state is not None
        and state.state is PerimeterMode.ARMED
        and state.pet_position_state is PetPositionState.OUTSIDE
    )
    critical = is_out or pet.status is PetStatus.LOST
    severity = AlarmSeverity.CRITICAL if critical else AlarmSeverity.HIGH
    alarm = await alarms.find_open(db, pet.id, AlarmType.DEVICE_OFFLINE)
    if alarm:
        if not critical or alarm.severity is AlarmSeverity.CRITICAL:
            return False
        await _raise(db, alarm, severity, "Ljubimac nije u perimetru, a ogrlica se ne javlja.")
        times = await escalation.load_times(db)
        if alarm.status is AlarmStatus.OPEN:
            await escalation.schedule(db, alarm.id, now, escalation.offline_calls(times))
        return True
    # Somebody may have closed it by hand while the collar is still silent.
    told = select(Alarm.id).where(
        Alarm.pet_id == pet.id,
        Alarm.type == AlarmType.DEVICE_OFFLINE,
        Alarm.device_id == device.id,
        Alarm.opened_at >= device.last_seen_at,
    )
    if await db.scalar(told.limit(1)):
        return False
    last = await last_position(db, pet.id)
    await alarms.open_new(
        db,
        pet.id,
        AlarmType.DEVICE_OFFLINE,
        severity,
        now,
        device_id=device.id,
        position_id=last.id if last else None,
    )
    return True


async def _battery(db: AsyncSession, pet: Pet, device: Device) -> bool:
    percent = device.battery_percent
    if percent is None:
        return False
    if percent >= CHARGED_PERCENT:
        device.battery_told = None
        return await _close(db, pet.id, AlarmType.LOW_BATTERY, "Baterija je napunjena.")
    if percent >= LOW_PERCENT:
        return False
    empty = percent < EMPTY_PERCENT
    limit = EMPTY_PERCENT if empty else LOW_PERCENT
    if device.battery_told is not None and device.battery_told <= limit:
        return False
    device.battery_told = limit
    severity = AlarmSeverity.HIGH if empty else AlarmSeverity.MEDIUM
    details = {"battery_percent": percent}
    alarm = await alarms.find_open(db, pet.id, AlarmType.LOW_BATTERY)
    if alarm is None:
        await alarms.open_new(
            db,
            pet.id,
            AlarmType.LOW_BATTERY,
            severity,
            utcnow(),
            device_id=device.id,
            details=details,
        )
        return True
    alarm.details = alarm.details | details
    await _raise(db, alarm, severity, f"Baterija je na {percent}%.")
    # Whoever knew about 20% does not know about 10%.
    alarms.release(alarm)
    await escalation.start(db, alarm, utcnow())
    return True


async def _look(db: AsyncSession, pet_id: uuid.UUID) -> None:
    pet, device = await _worn(db, pet_id)
    if pet is None:
        # The owner's data was deleted a moment ago.
        return
    state = await lock_state(db, pet_id)
    if device is None or pet.status not in (PetStatus.ACTIVE, PetStatus.LOST):
        changed = [await _close(db, pet_id, type_, "Ogrlica je skinuta.") for type_ in _WATCHED]
    else:
        changed = [await _silence(db, pet, device, state), await _battery(db, pet, device)]
    if any(changed):
        await notify(db, pet_id)


async def sweep() -> None:
    """Safe to run from several places at once."""
    async with SessionLocal() as db:
        watched = exists().where(
            Alarm.pet_id == Pet.id,
            Alarm.type.in_(_WATCHED),
            Alarm.status != AlarmStatus.RESOLVED,
        )
        worn = (
            select(DeviceAssignment.pet_id)
            .join(Device)
            .where(
                DeviceAssignment.returned_at.is_(None),
                or_(
                    Device.last_seen_at <= utcnow() - OFFLINE_MIN,
                    Device.battery_percent < LOW_PERCENT,
                    Device.battery_told.is_not(None),
                ),
            )
        )
        pet_ids = list(await db.scalars(select(Pet.id).where(or_(Pet.id.in_(worn), watched))))
        await db.rollback()
        for pet_id in pet_ids:
            await _look(db, pet_id)
            await db.commit()
