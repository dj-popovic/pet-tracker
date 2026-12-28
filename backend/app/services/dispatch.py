"""Carries out the escalation (chapter 7): steps whose time has come, and people's answers.

The order of the locks is the same as everywhere: the pet, `perimeter_states`, alarms, steps.
"""

import logging
import uuid
from collections.abc import Iterable
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.db import SessionLocal
from app.models import (
    AcknowledgedVia,
    Alarm,
    AlarmEventType,
    AlarmStatus,
    AlarmType,
    Channel,
    EscalationStep,
    MessageStatus,
    Notification,
    OperatorTask,
    Pet,
    Role,
    StepStatus,
    TaskType,
    User,
)
from app.services import alarms, escalation
from app.services.escalation import AWAY, StepKind, Times, kind_of, load_times
from app.services.live import notify
from app.services.messages import Person, person, send
from app.services.perimeter import lock_state

logger = logging.getLogger(__name__)

_K = StepKind
_PRESS = "Pritisnite 1 da preuzmete alarm."


def _owner(alarm: Alarm) -> Person:
    return person(alarm.pet.owner.user)


def _backup(alarm: Alarm) -> list[Person]:
    owner = alarm.pet.owner
    if not owner.backup_contact_phone:
        return []
    return [Person(owner.backup_contact_name or "Rezervni kontakt", owner.backup_contact_phone)]


def _once(people: Iterable[Person]) -> list[Person]:
    return list({who.user_id or who.phone: who for who in people}.values())


async def _staff(db: AsyncSession, now: datetime, *, only_admins: bool = False) -> list[Person]:
    users = await (escalation.admins(db) if only_admins else escalation.on_duty(db, now))
    return [person(user) for user in users]


def _happened(alarm: Alarm) -> tuple[str, str]:
    """A short title and a sentence, in Serbian because people read and hear them."""
    pet = alarm.pet
    if alarm.type is AlarmType.PERIMETER_EXIT:
        left = alarms.by_sex(pet, "napustio", "napustila")
        return f"{pet.name} je van perimetra", f"{pet.name} je {left} dozvoljeni prostor."
    if alarm.type is AlarmType.COLLAR_REMOVED:
        return f"{pet.name}: skinuta ogrlica", f"Ogrlica ljubimca {pet.name} javlja da je skinuta."
    if alarm.type is AlarmType.PET_REPORTED_LOST:
        gone = alarms.by_sex(pet, "nestao", "nestala")
        return f"{pet.name} je {gone}", f"Vlasnik je prijavio da je {pet.name} {gone}."
    if alarm.type is AlarmType.DEVICE_OFFLINE:
        return f"{pet.name}: ogrlica bez veze", f"Ogrlica ljubimca {pet.name} se ne javlja."
    if alarm.type is AlarmType.WALK_OVERDUE:
        return (
            f"{pet.name}: šetnja traje predugo",
            f"Vreme šetnje za ljubimca {pet.name} je isteklo, a perimetar je i dalje pauziran.",
        )
    percent = alarm.details.get("battery_percent")
    return (
        f"{pet.name}: slaba baterija",
        f"Baterija ogrlice ljubimca {pet.name} je na {percent}%. Napunite je.",
    )


# --- the steps -------------------------------------------------------------


def _still_needed(alarm: Alarm, kind: StepKind) -> bool:
    if alarm.status is AlarmStatus.RESOLVED or alarm.returned_at is not None:
        return False
    waits_for_owner = kind in (_K.OFFER_HELP, _K.HAND_OVER)
    return waits_for_owner == (alarm.status is AlarmStatus.ACKNOWLEDGED)


async def _run(db: AsyncSession, alarm: Alarm, kind: StepKind, now: datetime, times: Times) -> None:
    title, text = _happened(alarm)
    owner = _owner(alarm)

    def push(people: Iterable[Person], *, loud: bool = True) -> None:
        send(db, Channel.PUSH, _once(people), title, text, alarm=alarm, loud=loud)

    def call(people: Iterable[Person]) -> None:
        said = f"{text} {_PRESS}"
        send(db, Channel.CALL, _once(people), title, said, alarm=alarm, loud=True)

    def sms(people: Iterable[Person]) -> None:
        send(db, Channel.SMS, _once(people), title, text, alarm=alarm)

    if kind in (_K.FIRST_PUSH, _K.PUSH_AGAIN):
        push([owner, *await _staff(db, now)])
        if kind is _K.FIRST_PUSH and alarm.type in AWAY and not owner.push:
            # The app cannot wake the owner up, so there is nothing to wait for.
            await escalation.schedule(db, alarm.id, now, {_K.OWNER_CALL: 0})
    elif kind is _K.OWNER_CALL:
        call([owner])
        sms([owner])
    elif kind is _K.DUTY_CALL:
        call(await _staff(db, now))
    elif kind is _K.BACKUP_CALL:
        people = [*_backup(alarm), *await _staff(db, now, only_admins=True)]
        call(people)
        sms(people)
    elif kind is _K.REPEAT:
        call([owner, *await _staff(db, now, only_admins=True)])
    elif kind is _K.OWNER_SMS:
        sms([owner])
    elif kind is _K.LOST_DUTY:
        people = await _staff(db, now)
        push(people)
        call(people)
    elif kind is _K.LOST_ADMIN:
        people = await _staff(db, now, only_admins=True)
        push(people)
        call(people)
    elif kind is _K.BATTERY_LOW:
        push([owner], loud=False)
    elif kind is _K.BATTERY_EMPTY:
        push([owner])
        sms([owner])
        await _battery_task(db, alarm)
    elif kind is _K.HELP:
        await _ask_duty(db, alarm, now, f"{owner.name} traži pomoć.")
    elif kind is _K.OFFER_HELP:
        await _offer_help(db, alarm, now, times)
    elif kind is _K.HAND_OVER:
        await _hand_over(db, alarm, now, times)


async def _ask_duty(db: AsyncSession, alarm: Alarm, now: datetime, why: str) -> None:
    title, text = _happened(alarm)
    people = _once(await _staff(db, now))
    send(db, Channel.PUSH, people, title, f"{text} {why}", alarm=alarm, loud=True)
    send(db, Channel.CALL, people, title, f"{text} {why} {_PRESS}", alarm=alarm, loud=True)


async def _offer_help(db: AsyncSession, alarm: Alarm, now: datetime, times: Times) -> None:
    title = "Treba li vam pomoć?"
    text = f"{alarm.pet.name} je i dalje van perimetra."
    send(db, Channel.PUSH, [_owner(alarm)], title, text, alarm=alarm, loud=True)
    alarms.add_event(db, alarm, AlarmEventType.HELP_OFFERED, now)
    await escalation.schedule(db, alarm.id, now, {_K.HAND_OVER: times.help_answer_minutes})


async def _hand_over(db: AsyncSession, alarm: Alarm, now: datetime, times: Times) -> None:
    alarms.release(alarm)
    alarm.help_needed_at = now
    alarms.add_event(db, alarm, AlarmEventType.HANDED_OVER, now)
    await _ask_duty(db, alarm, now, "Vlasnik se ne javlja.")
    plan = escalation.plan_from_duty(times)
    plan.pop(_K.HELP)
    await escalation.schedule(db, alarm.id, now, plan)


async def _battery_task(db: AsyncSession, alarm: Alarm) -> None:
    """The pet's row is locked, so there is at most one."""
    open_task = select(OperatorTask.id).where(
        OperatorTask.pet_id == alarm.pet_id,
        OperatorTask.type == TaskType.LOW_BATTERY,
        OperatorTask.completed_at.is_(None),
    )
    if not await db.scalar(open_task):
        db.add(OperatorTask(type=TaskType.LOW_BATTERY, pet_id=alarm.pet_id, details={}))


async def lock_alarm(db: AsyncSession, alarm_id: uuid.UUID, pet_id: uuid.UUID) -> Alarm:
    """The row of the pet too: a new task must not appear twice."""
    await db.execute(select(Pet.id).where(Pet.id == pet_id).with_for_update(key_share=True))
    await lock_state(db, pet_id)
    return (
        await db.scalars(
            select(Alarm)
            .where(Alarm.id == alarm_id)
            .with_for_update(of=Alarm)
            .execution_options(populate_existing=True)
        )
    ).one()


async def _one(
    db: AsyncSession, step_id: uuid.UUID, alarm_id: uuid.UUID, pet_id: uuid.UUID
) -> None:
    alarm = await lock_alarm(db, alarm_id, pet_id)
    step = await db.scalar(
        select(EscalationStep)
        .where(EscalationStep.id == step_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    now = utcnow()
    if step is None or step.status is not StepStatus.PENDING or step.due_at > now:
        return
    times, kind = await load_times(db), kind_of(step.step)
    # After a long outage only the last of the repeated calls makes sense.
    missed = kind is _K.REPEAT and now - step.due_at >= timedelta(
        minutes=times.repeat_every_minutes
    )
    if missed or not _still_needed(alarm, kind):
        step.status = StepStatus.CANCELLED
    else:
        # First, because the step may plan itself again.
        step.status, step.executed_at = StepStatus.DONE, now
        await db.flush()
        await _run(db, alarm, kind, now, times)
    await notify(db, pet_id)


async def _stop_ringing(db: AsyncSession) -> None:
    limit = utcnow() - timedelta(seconds=(await load_times(db)).ring_seconds)
    ringing = await db.scalars(
        select(Notification)
        .where(Notification.status == MessageStatus.RINGING, Notification.sent_at <= limit)
        .with_for_update(skip_locked=True)
    )
    for call in ringing:
        await _finish(db, call, MessageStatus.NO_ANSWER)
    await db.commit()


async def sweep() -> None:
    """Safe to run from several places at once: a step is locked, done and marked together."""
    async with SessionLocal() as db:
        await _stop_ringing(db)
        due = (
            await db.execute(
                select(EscalationStep.id, Alarm.id, Alarm.pet_id)
                .join(Alarm, Alarm.id == EscalationStep.alarm_id)
                .where(
                    EscalationStep.status == StepStatus.PENDING, EscalationStep.due_at <= utcnow()
                )
                .order_by(EscalationStep.due_at)
            )
        ).all()
        await db.rollback()
        for step_id, alarm_id, pet_id in due:
            try:
                await _one(db, step_id, alarm_id, pet_id)
                await db.commit()
            except Exception:
                # One broken alarm must not silence the others.
                logger.exception("escalation step failed", extra={"alarm_id": str(alarm_id)})
                await db.rollback()


# --- answers ---------------------------------------------------------------


async def take_over(
    db: AsyncSession,
    alarm: Alarm,
    via: AcknowledgedVia,
    *,
    user: User | None = None,
    contact: str | None = None,
) -> bool:
    """`alarm` is locked. Returns whether anything changed: whoever was first keeps it."""
    now = utcnow()
    is_owner = user is not None and user.role is Role.OWNER
    if alarm.status is AlarmStatus.ACKNOWLEDGED and is_owner and await is_help_offered(db, alarm):
        # "No, I am still on my way."
        await escalation.cancel(db, alarm.id)
        await _ask_later(db, alarm, now)
        return True
    if alarm.status is not AlarmStatus.OPEN:
        return False
    alarm.status = AlarmStatus.ACKNOWLEDGED
    alarm.acknowledged_by, alarm.acknowledged_contact = user, contact
    alarm.acknowledged_via, alarm.acknowledged_at = via, now
    alarm.help_needed_at = None
    actor_id = user.id if user else None
    alarms.add_event(db, alarm, AlarmEventType.ACKNOWLEDGED, now, actor_id=actor_id, note=contact)
    await escalation.cancel(db, alarm.id)
    if alarm.type not in AWAY:
        return True
    if user is None or is_owner:
        await _ask_later(db, alarm, now)
    title, _ = _happened(alarm)
    if user is None:
        text = f"{contact} preuzima alarm."
        people = _once([_owner(alarm), *await _staff(db, now)])
        send(db, Channel.PUSH, people, title, text, alarm=alarm)
    elif not is_owner:
        role = "Administrator" if user.role is Role.ADMIN else "Operater"
        text = f"{role} {user.first_name} prati kretanje."
        send(db, Channel.PUSH, [_owner(alarm)], title, text, alarm=alarm)
    return True


async def _ask_later(db: AsyncSession, alarm: Alarm, now: datetime) -> None:
    times = await load_times(db)
    await escalation.schedule(db, alarm.id, now, {_K.OFFER_HELP: times.help_after_minutes})


async def is_help_offered(db: AsyncSession, alarm: Alarm) -> bool:
    """The question waits for an answer."""
    return bool(
        await db.scalar(
            select(EscalationStep.id).where(
                EscalationStep.alarm_id == alarm.id,
                EscalationStep.step == _K.HAND_OVER,
                EscalationStep.status == StepStatus.PENDING,
            )
        )
    )


async def need_help(db: AsyncSession, alarm: Alarm, actor: User) -> bool:
    """`alarm` is locked. The operator on duty is told at once, and nobody calls the owner."""
    by_staff = alarm.acknowledged_by is not None and alarm.acknowledged_by.role is not Role.OWNER
    if alarm.help_needed_at or by_staff:
        # Somebody is already on it.
        return False
    now = utcnow()
    alarms.release(alarm)
    alarm.help_needed_at = now
    alarms.add_event(db, alarm, AlarmEventType.HELP_NEEDED, now, actor_id=actor.id)
    await escalation.cancel(db, alarm.id)
    plan = escalation.plan_from_duty(await load_times(db))
    await escalation.schedule(db, alarm.id, now, plan)
    return True


_CALL_EVENT = {
    MessageStatus.VOICEMAIL: AlarmEventType.CALL_VOICEMAIL,
    MessageStatus.NO_ANSWER: AlarmEventType.CALL_NO_ANSWER,
}


async def _finish(db: AsyncSession, call: Notification, status: MessageStatus) -> None:
    now = utcnow()
    call.status, call.seen_at = status, now
    alarm = await db.get(Alarm, call.alarm_id) if call.alarm_id else None
    if alarm and status in _CALL_EVENT:
        alarms.add_event(db, alarm, _CALL_EVENT[status], now, note=call.recipient)


async def answer(db: AsyncSession, call_id: uuid.UUID, status: MessageStatus) -> None:
    """What the person on the phone did. Only pressing 1 takes the alarm over."""
    call = await db.get(Notification, call_id)
    alarm = await db.get(Alarm, call.alarm_id) if call and call.alarm_id else None
    if call is None:
        return
    if alarm:
        alarm = await lock_alarm(db, alarm.id, alarm.pet_id)
    await db.refresh(call, with_for_update=True)
    if call.status is not MessageStatus.RINGING:
        return
    await _finish(db, call, status)
    if alarm is None:
        return
    if status is MessageStatus.CONFIRMED:
        user = await db.get(User, call.user_id) if call.user_id else None
        contact = None if user else call.recipient
        await take_over(db, alarm, AcknowledgedVia.CALL, user=user, contact=contact)
    await notify(db, alarm.pet_id)
