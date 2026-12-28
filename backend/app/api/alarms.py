"""Seeing, taking over and closing alarms. Opening them is in services/perimeter.py."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Request
from sqlalchemy import func, select

from app.api.deps import ClientIp, CurrentUser
from app.clock import utcnow
from app.db import Db
from app.errors import ApiError, not_found
from app.models import (
    AcknowledgedVia,
    Alarm,
    AlarmEvent,
    AlarmEventType,
    AlarmResolution,
    AlarmStatus,
    AlarmType,
    Owner,
    PerimeterMode,
    PerimeterState,
    Pet,
    PetPositionState,
    StateReason,
    User,
)
from app.schemas.common import Page, PagingDep
from app.schemas.perimeter import (
    AlarmBrief,
    AlarmDetailOut,
    AlarmEventOut,
    AlarmOut,
    NoteIn,
    ResolveIn,
)
from app.services import alarms, audit, lost, perimeter, photos
from app.services.live import notify, position_out
from app.services.permissions import Permission, Scope, ensure_access, scope_for
from app.services.records import get_pet

router = APIRouter(prefix="/api/alarms", tags=["alarms"])


def _name(user: User | None) -> str | None:
    return f"{user.first_name} {user.last_name}" if user else None


def _out(alarm: Alarm) -> AlarmOut:
    pet, owner, position = alarm.pet, alarm.pet.owner.user, alarm.trigger_position
    primary = next((photo for photo in pet.photos if photo.is_primary), None)
    return AlarmOut(
        **AlarmBrief.model_validate(alarm, from_attributes=True).model_dump(),
        pet_id=pet.id,
        pet_name=pet.name,
        photo=photos.photo_out(primary) if primary else None,
        owner_name=f"{owner.first_name} {owner.last_name}",
        owner_phone=owner.phone or "",
        position=position_out(position) if position else None,
        distance_m=alarm.details.get("distance_m"),
        acknowledged_by=_name(alarm.acknowledged_by) or alarm.acknowledged_contact,
        acknowledged_via=alarm.acknowledged_via,
        acknowledged_at=alarm.acknowledged_at,
        resolved_by=_name(alarm.resolved_by),
        resolved_at=alarm.resolved_at,
        resolution=alarm.resolution,
        resolution_note=alarm.resolution_note,
    )


async def _detail(db: Db, alarm: Alarm) -> AlarmDetailOut:
    events = await db.scalars(
        select(AlarmEvent)
        .where(AlarmEvent.alarm_id == alarm.id)
        .order_by(AlarmEvent.at, AlarmEvent.created_at)
    )
    return AlarmDetailOut(
        **_out(alarm).model_dump(),
        events=[
            AlarmEventOut(
                id=event.id, type=event.type, at=event.at, actor=_name(event.actor), note=event.note
            )
            for event in events
        ],
    )


async def _get(db: Db, alarm_id: uuid.UUID, user: User) -> Alarm:
    alarm = await db.get(Alarm, alarm_id)
    if alarm is None:
        raise not_found()
    ensure_access(
        user.role, user.id, Permission.ALARM_HANDLE, resource_owner_id=alarm.pet.owner.user_id
    )
    return alarm


async def _lock(db: Db, alarm: Alarm) -> PerimeterState | None:
    """In the same order as everywhere, so that two transactions never wait for each other."""
    state = await perimeter.lock_state(db, alarm.pet_id)
    await db.refresh(alarm, with_for_update={"of": Alarm})
    return state


@router.get("")
async def list_alarms(
    db: Db,
    user: CurrentUser,
    page: PagingDep,
    status: Annotated[list[AlarmStatus] | None, Query()] = None,
    pet_id: uuid.UUID | None = None,
) -> Page[AlarmOut]:
    """Those that are not closed come first, and then the newest."""
    query = select(Alarm)
    if scope_for(user.role, Permission.ALARM_HANDLE) is not Scope.ALL:
        query = query.join(Pet).join(Owner).where(Owner.user_id == user.id)
    if status:
        query = query.where(Alarm.status.in_(status))
    if pet_id:
        query = query.where(Alarm.pet_id == pet_id)
    ids = query.with_only_columns(Alarm.id).subquery()
    total = await db.scalar(select(func.count()).select_from(ids)) or 0
    rows = await db.scalars(
        query.order_by(Alarm.status == AlarmStatus.RESOLVED, Alarm.opened_at.desc(), Alarm.id)
        .limit(page.limit)
        .offset(page.offset)
    )
    return Page(items=[_out(alarm) for alarm in rows.unique()], total=total)


@router.get("/{alarm_id}")
async def get_alarm(alarm_id: uuid.UUID, db: Db, user: CurrentUser) -> AlarmDetailOut:
    return await _detail(db, await _get(db, alarm_id, user))


@router.post("/{alarm_id}/acknowledge")
async def acknowledge_alarm(
    alarm_id: uuid.UUID, request: Request, db: Db, user: CurrentUser, ip: ClientIp
) -> AlarmDetailOut:
    """Idempotent: whoever was first keeps it."""
    alarm = await _get(db, alarm_id, user)
    await _lock(db, alarm)
    if alarm.status is AlarmStatus.OPEN:
        now = utcnow()
        alarm.status = AlarmStatus.ACKNOWLEDGED
        alarm.acknowledged_by = user
        # The app sends a token, and the panel a cookie.
        by_app = "authorization" in request.headers
        alarm.acknowledged_via = AcknowledgedVia.APP if by_app else AcknowledgedVia.PANEL
        alarm.acknowledged_at = now
        alarms.add_event(db, alarm, AlarmEventType.ACKNOWLEDGED, now, actor_id=user.id)
        details = {"alarm_id": str(alarm.id), "pet_id": str(alarm.pet_id)}
        audit.record(db, "alarm.acknowledged", actor_id=user.id, ip=ip, details=details)
        await notify(db, alarm.pet_id)
        await db.commit()
    return await _detail(db, alarm)


@router.post("/{alarm_id}/notes")
async def add_alarm_note(
    alarm_id: uuid.UUID, body: NoteIn, db: Db, user: CurrentUser
) -> AlarmDetailOut:
    alarm = await _get(db, alarm_id, user)
    alarms.add_event(db, alarm, AlarmEventType.NOTE, utcnow(), actor_id=user.id, note=body.note)
    await db.commit()
    return await _detail(db, alarm)


@router.post("/{alarm_id}/resolve")
async def resolve_alarm(
    alarm_id: uuid.UUID, body: ResolveIn, db: Db, user: CurrentUser, ip: ClientIp
) -> AlarmDetailOut:
    """Idempotent. While the pet is outside, only a false alarm can be closed (chapter 6.2)."""
    alarm = await _get(db, alarm_id, user)
    is_search = alarm.type is AlarmType.PET_REPORTED_LOST
    pet = await get_pet(db, alarm.pet_id, user, Permission.ALARM_HANDLE, lock=is_search)
    state = await _lock(db, alarm)
    if alarm.status is AlarmStatus.RESOLVED:
        return await _detail(db, alarm)
    false_alarm = body.resolution is AlarmResolution.FALSE_ALARM
    if alarm.type is AlarmType.PERIMETER_EXIT and state:
        outside = state.pet_position_state is PetPositionState.OUTSIDE
        if outside and state.state is PerimeterMode.ARMED and not false_alarm:
            raise ApiError(409, "pet_is_outside", "The pet is still outside")
        if false_alarm:
            await perimeter.reset(db, state, StateReason.FALSE_ALARM, changed_by=user.id)
    if alarm.type is AlarmType.WALK_OVERDUE and state and state.state is PerimeterMode.PAUSED:
        # Closing it alone would leave the perimeter off, and nobody would be told again.
        raise ApiError(409, "pause_is_over", "End the pause or make it longer")
    if is_search:
        await lost.close(db, pet, user, body.resolution, body.note)
    else:
        alarms.close(db, alarm, utcnow(), body.resolution, actor_id=user.id, note=body.note)
    details = {
        "alarm_id": str(alarm.id),
        "pet_id": str(alarm.pet_id),
        "resolution": body.resolution.value,
    }
    audit.record(db, "alarm.resolved", actor_id=user.id, ip=ip, details=details)
    await notify(db, alarm.pet_id)
    await db.flush()
    await db.refresh(alarm)
    await db.commit()
    return await _detail(db, alarm)
