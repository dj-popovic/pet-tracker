"""Pausing the perimeter for a walk or a transport, and what happens when its time is over
(chapter 6.3). Whoever calls `pause`, `resume` or `stop` holds the lock on `perimeter_states`.
"""

import uuid
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import LOCAL_ZONE, utcnow
from app.db import SessionLocal
from app.errors import ApiError
from app.models import (
    Alarm,
    AlarmResolution,
    AlarmSeverity,
    AlarmType,
    Channel,
    PauseReason,
    PerimeterMode,
    PerimeterState,
    Pet,
    PetPositionState,
    StateReason,
    User,
)
from app.schemas.common import invalid
from app.services import alarms
from app.services.live import notify
from app.services.messages import person, send
from app.services.perimeter import (
    Rules,
    Standing,
    last_position,
    load_rules,
    lock_state,
    move,
    worn_device,
)

_S = PetPositionState


async def _close(
    db: AsyncSession,
    pet_id: uuid.UUID,
    type_: AlarmType,
    resolution: AlarmResolution,
    actor: User | None = None,
) -> None:
    alarm = await alarms.find_open(db, pet_id, type_)
    if alarm:
        await alarms.close(db, alarm, utcnow(), resolution, actor_id=actor.id if actor else None)


async def _tell_owner(db: AsyncSession, pet_id: uuid.UUID, title: str, text: str) -> None:
    pet = await db.get_one(Pet, pet_id)
    send(db, Channel.PUSH, [person(pet.owner.user)], f"{pet.name}: {title}", text)


async def pause(
    db: AsyncSession,
    state: PerimeterState,
    reason: PauseReason,
    until: datetime,
    actor: User,
    *,
    unlimited: bool,
) -> bool:
    """Start a pause, or change the one that is on. Returns whether anything changed.

    `unlimited`: moving the end again and again may add up to more than the longest pause.
    """
    now = utcnow()
    running = state.state is PerimeterMode.PAUSED
    if running and (state.pause_reason, state.planned_resume_at) == (reason, until):
        return False
    if until <= now:
        raise invalid({"resume_at": "in_past"})
    begun = state.paused_at if running and state.paused_at and not unlimited else now
    if until > begun + timedelta(hours=(await load_rules(db)).max_pause_hours):
        raise invalid({"resume_at": "pause_too_long"})
    state.pause_reason, state.planned_resume_at = reason, until
    state.reminded_at = None
    state.changed_by_id = actor.id
    if not running:
        state.paused_at = now
        # A suspicion ends here. The votes start again, so that what the collar sent before the
        # walk does not count as coming home.
        known = state.pet_position_state
        begin = Standing(_S.UNKNOWN if known is _S.SUSPECT else known)
        move(db, state, begin, StateReason.PAUSED, mode=PerimeterMode.PAUSED, changed_by=actor.id)
        # Whoever pauses says that the pet is with somebody.
        await _close(db, state.pet_id, AlarmType.PERIMETER_EXIT, AlarmResolution.OWNER_WALK, actor)
    await _close(db, state.pet_id, AlarmType.WALK_OVERDUE, AlarmResolution.OWNER_WALK, actor)
    # Also to the owner who did it: somebody else may be holding the phone (chapter 9).
    clock = until.astimezone(LOCAL_ZONE)
    text = f"Pauziran je do {clock:%H:%M}. Ako to niste bili vi, pozovite operatera."
    await _tell_owner(db, state.pet_id, "Perimetar je pauziran", text)
    return True


def _is_known(state: PerimeterState, rules: Rules) -> bool:
    seen = state.last_evaluated_fix_at
    return seen is not None and utcnow() - seen <= timedelta(minutes=rules.known_minutes)


def stop(
    db: AsyncSession,
    state: PerimeterState,
    to: Standing,
    reason: StateReason,
    *,
    changed_by: uuid.UUID | None = None,
) -> None:
    """The perimeter guards again."""
    state.pause_reason = state.paused_at = state.planned_resume_at = state.reminded_at = None
    state.changed_by_id = changed_by
    move(db, state, to, reason, mode=PerimeterMode.ARMED, changed_by=changed_by)


async def resume(db: AsyncSession, state: PerimeterState, actor: User, *, confirmed: bool) -> bool:
    """Returns whether anything changed. Without a fresh place at home it must be confirmed."""
    if state.state is PerimeterMode.ARMED:
        return False
    position = state.pet_position_state
    outside = state.outside_votes > 0 or (position is _S.OUTSIDE and state.inside_votes == 0)
    if not confirmed:
        if not _is_known(state, await load_rules(db)):
            raise ApiError(409, "resume_unknown", "It is not known where the pet is")
        if outside:
            raise ApiError(409, "resume_outside", "The last place is outside")
    # An armed perimeter must never start with a pet that is out and no alarm about it.
    home = position is _S.INSIDE and not outside
    to = Standing(_S.INSIDE if home else _S.UNKNOWN)
    stop(db, state, to, StateReason.RESUMED, changed_by=actor.id)
    await _close(db, state.pet_id, AlarmType.WALK_OVERDUE, AlarmResolution.OWNER_WALK, actor)
    return True


# --- the job of the worker -------------------------------------------------


async def _pause_is_over(db: AsyncSession, pet_id: uuid.UUID, rules: Rules) -> None:
    state = await lock_state(db, pet_id)
    now = utcnow()
    if (
        state is None
        or state.state is not PerimeterMode.PAUSED
        or state.planned_resume_at is None
        or state.planned_resume_at > now
    ):
        return
    device = await worn_device(db, pet_id)
    home = state.pet_position_state is _S.INSIDE and state.inside_votes >= 2
    if home and _is_known(state, rules):
        stop(db, state, Standing(_S.INSIDE, 0, state.inside_votes), StateReason.PET_HOME)
        await _close(db, pet_id, AlarmType.WALK_OVERDUE, AlarmResolution.RETURNED)
        await _tell_owner(db, pet_id, "Perimetar je ponovo aktivan", "Ljubimac je kod kuće.")
    elif device is None:
        # Nobody can say where the pet is, and nobody is waiting for it.
        stop(db, state, Standing(_S.UNKNOWN), StateReason.COLLAR_CHANGED)
        await _close(db, pet_id, AlarmType.WALK_OVERDUE, AlarmResolution.OTHER)
    elif state.reminded_at is None:
        # The apps show the question from this moment on.
        state.reminded_at = now
        await _tell_owner(db, pet_id, "Da li ste se vratili?", "Vreme šetnje je isteklo.")
    elif now - state.reminded_at >= timedelta(minutes=rules.overdue_minutes):
        opened = await db.scalar(
            select(Alarm.id).where(
                Alarm.pet_id == pet_id,
                Alarm.type == AlarmType.WALK_OVERDUE,
                Alarm.opened_at >= state.reminded_at,
            )
        )
        if opened:
            return
        last = await last_position(db, pet_id)
        await alarms.open_new(
            db,
            pet_id,
            AlarmType.WALK_OVERDUE,
            AlarmSeverity.HIGH,
            now,
            device_id=device.id,
            position_id=last.id if last else None,
        )
    else:
        return
    await notify(db, pet_id)


async def sweep() -> None:
    """Safe to run from several places at once."""
    async with SessionLocal() as db:
        rules = await load_rules(db)
        over = list(
            await db.scalars(
                select(PerimeterState.pet_id).where(
                    PerimeterState.state == PerimeterMode.PAUSED,
                    PerimeterState.planned_resume_at <= utcnow(),
                )
            )
        )
        await db.rollback()
        for pet_id in over:
            await _pause_is_over(db, pet_id, rules)
            await db.commit()
