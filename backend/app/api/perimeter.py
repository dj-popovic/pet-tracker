"""Drawing the perimeter. The rules are in services/perimeter.py."""

import uuid
from typing import Any

from fastapi import APIRouter
from sqlalchemy import func, select

from app.api.deps import ClientIp, CurrentUser
from app.db import Db
from app.errors import ApiError
from app.models import (
    Perimeter,
    PerimeterMode,
    PerimeterShape,
    PerimeterState,
    Pet,
    PetStatus,
    Point,
    User,
)
from app.schemas.common import invalid
from app.schemas.perimeter import PauseIn, PerimeterIn, PerimeterOut, ResumeIn
from app.services import audit, perimeter, walks
from app.services.live import notify, perimeter_out
from app.services.permissions import Permission, Scope, scope_for
from app.services.records import get_pet

router = APIRouter(prefix="/api/pets/{pet_id}/perimeter", tags=["perimeter"])


async def _is_simple(db: Db, points: list[Point]) -> bool:
    """A shape with an area, whose edges do not cross."""
    ring = ", ".join(f"{point.lon} {point.lat}" for point in [*points, points[0]])
    valid = await db.scalar(select(func.ST_IsValid(func.ST_GeomFromText(f"POLYGON(({ring}))"))))
    return bool(valid)


@router.get("")
async def get_perimeter(pet_id: uuid.UUID, db: Db, user: CurrentUser) -> PerimeterOut | None:
    """Empty when nobody has drawn it yet."""
    pet = await get_pet(db, pet_id, user, Permission.PERIMETER_VIEW)
    row = (
        await db.execute(
            select(Perimeter, PerimeterState)
            .join(PerimeterState, PerimeterState.pet_id == Perimeter.pet_id)
            .where(Perimeter.pet_id == pet.id, Perimeter.is_current)
        )
    ).one_or_none()
    return perimeter_out(row[0], row[1]) if row else None


@router.put("")
async def set_perimeter(
    pet_id: uuid.UUID, body: PerimeterIn, db: Db, user: CurrentUser, ip: ClientIp
) -> PerimeterOut:
    """A new version. The old one stays in the history."""
    pet = await get_pet(db, pet_id, user, Permission.PERIMETER_EDIT)
    buffer_m = body.buffer_m
    if buffer_m is None:
        buffer_m = (await perimeter.load_rules(db)).buffer_m
    values: dict[str, Any] = {"name": body.name, "buffer_m": buffer_m, "created_by": user.id}
    if body.shape is PerimeterShape.CIRCLE:
        center, radius_m = body.center, body.radius_m
        if center is None or radius_m is None:
            missing = {"center": center, "radius_m": radius_m}
            raise invalid({name: "missing" for name, value in missing.items() if value is None})
        drawn, state = await perimeter.draw_circle(
            db, pet.id, center=center, radius_m=radius_m, **values
        )
    else:
        if len(body.points) < 3:
            raise invalid({"points": "too_few_points"})
        if not await _is_simple(db, body.points):
            raise invalid({"points": "not_a_simple_shape"})
        drawn, state = await perimeter.draw(
            db, pet.id, shape=body.shape, geom=body.points, **values
        )
    details = {"pet_id": str(pet.id), "perimeter_id": str(drawn.id)}
    audit.record(db, "perimeter.changed", actor_id=user.id, ip=ip, details=details)
    await notify(db, pet.id)
    result = perimeter_out(drawn, state)
    await db.commit()
    return result


# --- walks -----------------------------------------------------------------


async def _to_guard(db: Db, pet_id: uuid.UUID, user: User) -> tuple[Perimeter, PerimeterState]:
    """The perimeter and its state, locked."""
    pet = await get_pet(db, pet_id, user, Permission.PERIMETER_PAUSE)
    state = await perimeter.lock_state(db, pet.id)
    drawn = await perimeter.current(db, pet.id)
    if state is None or drawn is None:
        raise ApiError(409, "no_perimeter", "Nobody has drawn the perimeter yet")
    return drawn, state


@router.post("/pause")
async def pause_perimeter(
    pet_id: uuid.UUID, body: PauseIn, db: Db, user: CurrentUser, ip: ClientIp
) -> PerimeterOut:
    """Idempotent. During a pause it changes the reason and the end of it."""
    drawn, state = await _to_guard(db, pet_id, user)
    # Read after the lock: the pet may have been reported as lost in the meantime.
    if await db.scalar(select(Pet.status).where(Pet.id == pet_id)) is PetStatus.LOST:
        raise ApiError(409, "pet_is_lost", "The pet is reported as lost")
    running = state.state is PerimeterMode.PAUSED
    is_staff = scope_for(user.role, Permission.PERIMETER_PAUSE) is Scope.ALL
    if await walks.pause(db, state, body.reason, body.resume_at, user, unlimited=is_staff):
        action = "perimeter.pause_changed" if running else "perimeter.paused"
        details = {
            "pet_id": str(pet_id),
            "reason": body.reason.value,
            "resume_at": body.resume_at.isoformat(),
        }
        audit.record(db, action, actor_id=user.id, ip=ip, details=details)
        await notify(db, pet_id)
    result = perimeter_out(drawn, state)
    await db.commit()
    return result


@router.post("/resume")
async def resume_perimeter(
    pet_id: uuid.UUID, body: ResumeIn, db: Db, user: CurrentUser, ip: ClientIp
) -> PerimeterOut:
    """Idempotent. `resume_outside` and `resume_unknown` ask for `confirm_outside`."""
    drawn, state = await _to_guard(db, pet_id, user)
    if await walks.resume(db, state, user, confirmed=body.confirm_outside):
        details = {"pet_id": str(pet_id), "confirmed": body.confirm_outside}
        audit.record(db, "perimeter.resumed", actor_id=user.id, ip=ip, details=details)
        await notify(db, pet_id)
    result = perimeter_out(drawn, state)
    await db.commit()
    return result
