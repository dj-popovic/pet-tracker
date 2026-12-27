from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select

from app.api.deps import CurrentUser, require
from app.db import Db
from app.models import User
from app.schemas.users import UserOut, UserPage
from app.services.permissions import Permission

router = APIRouter(prefix="/api", tags=["users"])


@router.get("/me")
async def get_me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.get("/users", dependencies=[Depends(require(Permission.USER_MANAGE))])
async def list_users(
    db: Db,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> UserPage:
    total = await db.scalar(select(func.count()).select_from(User)) or 0
    rows = await db.scalars(
        select(User).order_by(User.last_name, User.first_name, User.id).limit(limit).offset(offset)
    )
    return UserPage(items=[UserOut.model_validate(u) for u in rows], total=total)
