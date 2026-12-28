"""Drawing the perimeter. The rules are in services/perimeter.py."""

import uuid
from typing import Any

from fastapi import APIRouter
from sqlalchemy import func, select

from app.api.deps import ClientIp, CurrentUser
from app.db import Db
from app.models import Perimeter, PerimeterShape, PerimeterState, Point
from app.schemas.common import invalid
from app.schemas.perimeter import PerimeterIn, PerimeterOut
from app.services import audit, perimeter
from app.services.live import notify, perimeter_out
from app.services.permissions import Permission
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
