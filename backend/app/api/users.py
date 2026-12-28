import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import func, select

from app.api.deps import ClientIp, CurrentUser, require
from app.db import Db
from app.errors import ApiError, not_found
from app.models import Role, User
from app.schemas.common import Page, PagingDep, Search, merge
from app.schemas.users import StaffFields, StaffIn, UserDetailsOut, UserOut, UserPatch
from app.services import audit, invitations
from app.services.auth import discard_reset_codes, revoke_all_logins
from app.services.permissions import Permission
from app.services.records import apply, matches, save

router = APIRouter(prefix="/api", tags=["users"])

Admin = Annotated[User, Depends(require(Permission.USER_MANAGE))]


async def _out(db: Db, users: list[User]) -> list[UserDetailsOut]:
    statuses = await invitations.statuses(db, users)
    return [
        UserDetailsOut(
            **UserOut.model_validate(user).model_dump(),
            invitation_status=statuses[user.id],
            last_login_at=user.last_login_at,
        )
        for user in users
    ]


@router.get("/me")
async def get_me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.get("/users")
async def list_users(db: Db, _: Admin, page: PagingDep, q: Search = None) -> Page[UserDetailsOut]:
    query = select(User)
    if q:
        query = query.where(matches(q, User.first_name, User.last_name, User.email, User.phone))
    total = await db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = await db.scalars(
        query.order_by(User.last_name, User.first_name, User.id)
        .limit(page.limit)
        .offset(page.offset)
    )
    return Page(items=await _out(db, list(rows)), total=total)


@router.post("/users", status_code=201)
async def create_user(body: StaffIn, db: Db, admin: Admin, ip: ClientIp) -> UserDetailsOut:
    """A new admin or operator. Owners are created with their contact data in /api/owners."""
    user = User(**body.model_dump())
    db.add(user)
    await save(db)
    details = {"user_id": str(user.id), "role": user.role.value}
    audit.record(db, "user.created", actor_id=admin.id, ip=ip, details=details)
    await db.commit()
    return (await _out(db, [user]))[0]


@router.get("/users/{user_id}")
async def get_user(user_id: uuid.UUID, db: Db, _: Admin) -> UserDetailsOut:
    user = await db.get(User, user_id)
    if user is None:
        raise not_found()
    return (await _out(db, [user]))[0]


@router.patch("/users/{user_id}")
async def update_user(
    user_id: uuid.UUID,
    body: UserPatch,  # type: ignore[valid-type]
    db: Db,
    admin: Admin,
    ip: ClientIp,
) -> UserDetailsOut:
    user = await db.scalar(select(User).where(User.id == user_id).with_for_update(key_share=True))
    if user is None:
        raise not_found()
    sent = body.model_fields_set
    if user.role is Role.OWNER:
        if sent - {"is_active"}:
            raise ApiError(409, "edit_as_owner", "Change this data in /api/owners")
        values = {"is_active": bool(body.is_active)} if "is_active" in sent else {}
    else:
        values = merge(StaffFields, user, body).model_dump()
    # So that there is always an admin left.
    if user.id == admin.id and (
        values.get("is_active") is False or values.get("role", user.role) is not user.role
    ):
        raise ApiError(409, "own_account", "You cannot deactivate or demote yourself")
    changed = apply(user, values)
    await save(db)
    if "email" in changed:
        # They were sent to the old address.
        await invitations.discard(db, user.id)
        await discard_reset_codes(db, user.id)
    if "role" in changed or "is_active" in changed:
        await revoke_all_logins(db, user.id)
    if changed:
        details = {"user_id": str(user.id), "fields": changed}
        audit.record(db, "user.updated", actor_id=admin.id, ip=ip, details=details)
    await db.commit()
    return (await _out(db, [user]))[0]
