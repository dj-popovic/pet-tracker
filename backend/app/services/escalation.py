"""Who hears about an alarm and when: the plan of chapter 7.

A plan is written ahead as rows in `alarm_escalation_steps`. services/dispatch.py carries it out.
"""

import enum
import uuid
from collections.abc import Mapping
from datetime import datetime, timedelta

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Alarm,
    AlarmSeverity,
    AlarmType,
    DutyLevel,
    DutyShift,
    EscalationStep,
    Role,
    StepStatus,
    User,
)
from app.services.settings import load_settings


class Times(BaseModel):
    """Defaults, from the start. A row `escalation.<name>` in `app_settings` replaces one."""

    model_config = ConfigDict(frozen=True, extra="ignore")

    push_again_minutes: float = Field(default=1, gt=0, le=60)
    owner_call_minutes: float = Field(default=2, gt=0, le=60)
    duty_call_minutes: float = Field(default=4, gt=0, le=60)
    backup_call_minutes: float = Field(default=7, gt=0, le=60)
    repeat_from_minutes: float = Field(default=17, gt=0, le=120)
    repeat_every_minutes: float = Field(default=10, ge=1, le=120)
    repeat_for_minutes: float = Field(default=60, ge=0, le=720)
    # After somebody took the alarm over and the pet is still out.
    help_after_minutes: float = Field(default=15, gt=0, le=240)
    help_answer_minutes: float = Field(default=5, gt=0, le=60)
    offline_sms_minutes: float = Field(default=15, gt=0, le=240)
    lost_admin_minutes: float = Field(default=5, gt=0, le=60)
    ring_seconds: float = Field(default=45, ge=10, le=120)


async def load_times(db: AsyncSession) -> Times:
    return await load_settings(db, "escalation.", Times)


class StepKind(enum.StrEnum):
    FIRST_PUSH = "FIRST_PUSH"
    PUSH_AGAIN = "PUSH_AGAIN"
    OWNER_CALL = "OWNER_CALL"
    DUTY_CALL = "DUTY_CALL"
    BACKUP_CALL = "BACKUP_CALL"
    # REPEAT_1, REPEAT_2...
    REPEAT = "REPEAT"
    # The owner asked for the operator.
    HELP = "HELP"
    OFFER_HELP = "OFFER_HELP"
    HAND_OVER = "HAND_OVER"
    OWNER_SMS = "OWNER_SMS"
    LOST_DUTY = "LOST_DUTY"
    LOST_ADMIN = "LOST_ADMIN"
    BATTERY_LOW = "BATTERY_LOW"
    BATTERY_EMPTY = "BATTERY_EMPTY"


def kind_of(step: str) -> StepKind:
    return StepKind.REPEAT if step.startswith("REPEAT") else StepKind(step)


_K = StepKind
# The pet is not where it should be.
AWAY = (AlarmType.PERIMETER_EXIT, AlarmType.COLLAR_REMOVED)

Plan = dict[str, float]


def _repeats(times: Times, start: float) -> Plan:
    count = int(times.repeat_for_minutes // times.repeat_every_minutes)
    return {f"REPEAT_{n + 1}": start + n * times.repeat_every_minutes for n in range(count)}


def plan_for(type_: AlarmType, severity: AlarmSeverity, times: Times) -> Plan:
    """Each step with its minutes from now."""
    if type_ in AWAY:
        return {
            _K.FIRST_PUSH: 0,
            _K.PUSH_AGAIN: times.push_again_minutes,
            _K.OWNER_CALL: times.owner_call_minutes,
            _K.DUTY_CALL: times.duty_call_minutes,
            _K.BACKUP_CALL: times.backup_call_minutes,
        } | _repeats(times, times.repeat_from_minutes)
    if type_ is AlarmType.PET_REPORTED_LOST:
        return {_K.LOST_DUTY: 0, _K.LOST_ADMIN: times.lost_admin_minutes}
    if type_ is AlarmType.DEVICE_OFFLINE:
        plan: Plan = {_K.FIRST_PUSH: 0, _K.OWNER_SMS: times.offline_sms_minutes}
        return plan | (offline_calls(times) if severity is AlarmSeverity.CRITICAL else {})
    if type_ is AlarmType.LOW_BATTERY:
        return {_K.BATTERY_EMPTY if severity is AlarmSeverity.HIGH else _K.BATTERY_LOW: 0}
    return {_K.FIRST_PUSH: 0}


def offline_calls(times: Times) -> Plan:
    return {_K.OWNER_CALL: times.owner_call_minutes, _K.DUTY_CALL: times.duty_call_minutes}


def plan_from_duty(times: Times) -> Plan:
    """The owner needs help: the plan goes on from the operator, at the same pace."""
    ahead = times.duty_call_minutes
    return {
        _K.HELP: 0,
        _K.BACKUP_CALL: max(0, times.backup_call_minutes - ahead),
    } | _repeats(times, max(0, times.repeat_from_minutes - ahead))


async def schedule(
    db: AsyncSession, alarm_id: uuid.UUID, now: datetime, plan: Mapping[str, float]
) -> None:
    """A step that was already there starts again."""
    if not plan:
        return
    query = insert(EscalationStep).values(
        [
            {"alarm_id": alarm_id, "step": str(step), "due_at": now + timedelta(minutes=minutes)}
            for step, minutes in plan.items()
        ]
    )
    await db.execute(
        query.on_conflict_do_update(
            index_elements=[EscalationStep.alarm_id, EscalationStep.step],
            set_={
                "due_at": query.excluded.due_at,
                "status": StepStatus.PENDING,
                "executed_at": None,
            },
        )
    )


async def cancel(db: AsyncSession, alarm_id: uuid.UUID) -> None:
    """Whatever has not happened yet will not."""
    await db.execute(
        update(EscalationStep)
        .where(EscalationStep.alarm_id == alarm_id, EscalationStep.status == StepStatus.PENDING)
        .values(status=StepStatus.CANCELLED)
        .execution_options(synchronize_session=False)
    )


async def start(db: AsyncSession, alarm: Alarm, now: datetime) -> None:
    await cancel(db, alarm.id)
    await schedule(db, alarm.id, now, plan_for(alarm.type, alarm.severity, await load_times(db)))


# --- who is on duty --------------------------------------------------------


async def admins(db: AsyncSession) -> list[User]:
    query = select(User).where(User.role == Role.ADMIN, User.is_active).order_by(User.created_at)
    return list(await db.scalars(query))


async def on_duty(db: AsyncSession, now: datetime) -> list[User]:
    """The primary shift, without one the backup shift, and without that the admins."""
    shifts = list(
        await db.scalars(
            select(DutyShift)
            .join(User)
            .where(
                DutyShift.starts_at <= now,
                DutyShift.ends_at > now,
                User.is_active,
                User.role.in_((Role.OPERATOR, Role.ADMIN)),
            )
            .order_by(DutyShift.starts_at)
        )
    )
    for level in DutyLevel:
        people = list({s.user_id: s.user for s in shifts if s.level is level}.values())
        if people:
            return people
    return await admins(db)


async def uncovered(
    db: AsyncSession, begin: datetime, end: datetime
) -> list[tuple[datetime, datetime]]:
    """When nobody is on duty at any level."""
    shifts = await db.execute(
        select(DutyShift.starts_at, DutyShift.ends_at)
        .join(User)
        .where(DutyShift.ends_at > begin, DutyShift.starts_at < end, User.is_active)
        .order_by(DutyShift.starts_at)
    )
    gaps, covered = [], begin
    for starts_at, ends_at in shifts:
        if starts_at > covered:
            gaps.append((covered, starts_at))
        covered = max(covered, ends_at)
    if covered < end:
        gaps.append((covered, end))
    return gaps
