"""Opening, following and closing alarms (chapter 7), each with its escalation.

Whoever changes an alarm of the perimeter must hold the lock on the pet's `perimeter_states`.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Alarm,
    AlarmEvent,
    AlarmEventType,
    AlarmResolution,
    AlarmSeverity,
    AlarmStatus,
    AlarmType,
    Channel,
    Notification,
    Pet,
    Sex,
    User,
)
from app.services import escalation
from app.services.messages import Person, person, send


def add_event(
    db: AsyncSession,
    alarm: Alarm,
    type_: AlarmEventType,
    at: datetime,
    *,
    actor_id: uuid.UUID | None = None,
    note: str | None = None,
) -> None:
    db.add(AlarmEvent(alarm_id=alarm.id, type=type_, at=at, actor_id=actor_id, note=note))


def by_sex(pet: Pet, male: str, female: str) -> str:
    return female if pet.sex is Sex.FEMALE else male


def release(alarm: Alarm) -> None:
    """Nobody is taking care of it any more."""
    alarm.status = AlarmStatus.OPEN
    alarm.acknowledged_by = alarm.acknowledged_contact = None
    alarm.acknowledged_via = alarm.acknowledged_at = None


async def find_open(db: AsyncSession, pet_id: uuid.UUID, type_: AlarmType) -> Alarm | None:
    return await db.scalar(
        select(Alarm)
        .where(Alarm.pet_id == pet_id, Alarm.type == type_, Alarm.status != AlarmStatus.RESOLVED)
        .with_for_update(of=Alarm)
        # Somebody may have changed it since this session read it.
        .execution_options(populate_existing=True)
    )


async def open_new(
    db: AsyncSession,
    pet_id: uuid.UUID,
    type_: AlarmType,
    severity: AlarmSeverity,
    at: datetime,
    *,
    confirmed: bool = True,
    actor_id: uuid.UUID | None = None,
    device_id: uuid.UUID | None = None,
    position_id: uuid.UUID | None = None,
    details: dict[str, Any] | None = None,
) -> Alarm:
    """The caller knows that none of this type is open."""
    alarm = Alarm(
        pet_id=pet_id,
        device_id=device_id,
        type=type_,
        severity=severity,
        opened_at=at,
        confirmed=confirmed,
        trigger_position_id=position_id,
        details=details or {},
    )
    db.add(alarm)
    await db.flush()
    add_event(db, alarm, AlarmEventType.OPENED, at, actor_id=actor_id)
    await escalation.start(db, alarm, at)
    return alarm


async def open_exit(
    db: AsyncSession,
    pet_id: uuid.UUID,
    at: datetime,
    *,
    confirmed: bool,
    device_id: uuid.UUID | None,
    position_id: uuid.UUID | None,
    details: dict[str, Any],
) -> Alarm:
    """The pet is out. An alarm that is still open goes on instead of a second one."""
    alarm = await find_open(db, pet_id, AlarmType.PERIMETER_EXIT)
    if alarm is not None:
        alarm.returned_at = None
        alarm.confirmed = alarm.confirmed or confirmed
        # Whoever took it over believes that it ended, so everything starts again.
        release(alarm)
        add_event(db, alarm, AlarmEventType.LEFT_AGAIN, at)
        await escalation.start(db, alarm, at)
        return alarm
    return await open_new(
        db,
        pet_id,
        AlarmType.PERIMETER_EXIT,
        AlarmSeverity.CRITICAL,
        at,
        confirmed=confirmed,
        device_id=device_id,
        position_id=position_id,
        details=details,
    )


async def confirm_exit(db: AsyncSession, pet_id: uuid.UUID, at: datetime) -> None:
    alarm = await find_open(db, pet_id, AlarmType.PERIMETER_EXIT)
    if alarm and not alarm.confirmed:
        alarm.confirmed = True
        add_event(db, alarm, AlarmEventType.CONFIRMED, at)


async def mark_returned(db: AsyncSession, pet_id: uuid.UUID, at: datetime) -> None:
    alarm = await find_open(db, pet_id, AlarmType.PERIMETER_EXIT)
    if alarm and alarm.returned_at is None:
        alarm.returned_at = at
        add_event(db, alarm, AlarmEventType.RETURNED, at)
        await escalation.cancel(db, alarm.id)
        await _tell_all(db, alarm)


async def _tell_all(db: AsyncSession, alarm: Alarm) -> None:
    """Everybody who heard about the escape also hears that it is over."""
    told = await db.scalars(
        select(Notification).where(Notification.alarm_id == alarm.id).order_by(Notification.sent_at)
    )
    rows = list(told)
    accounts = await db.scalars(
        select(User).where(User.id.in_({row.user_id for row in rows}), User.is_active)
    )
    others = {row.phone: Person(row.recipient, row.phone) for row in rows if not row.user_id}
    back = by_sex(alarm.pet, "se vratio", "se vratila")
    title, text = f"{alarm.pet.name} {back}", f"{alarm.pet.name} {back} u perimetar."
    send(db, Channel.PUSH, [person(user) for user in accounts], title, text, alarm=alarm)
    send(db, Channel.SMS, list(others.values()), title, text, alarm=alarm)


async def close(
    db: AsyncSession,
    alarm: Alarm,
    at: datetime,
    resolution: AlarmResolution,
    *,
    actor_id: uuid.UUID | None = None,
    note: str | None = None,
) -> None:
    alarm.status = AlarmStatus.RESOLVED
    alarm.resolution = resolution
    alarm.resolution_note = note
    alarm.resolved_at = at
    alarm.resolved_by_id = actor_id
    alarm.help_needed_at = None
    await escalation.cancel(db, alarm.id)
    add_event(db, alarm, AlarmEventType.RESOLVED, at, actor_id=actor_id, note=note)
