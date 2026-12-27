import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import func, select

from app.api.deps import ClientIp, CurrentUser, require
from app.db import Db
from app.errors import forbidden
from app.models import Owner, Pet, Role, User
from app.schemas.common import Page, PagingDep, Search, invalid, merge
from app.schemas.owners import OwnerIn, OwnerOut, OwnerPatch
from app.services import audit, invitations
from app.services.auth import discard_reset_codes
from app.services.permissions import Permission
from app.services.records import address_changed, apply, get_owner, matches, save

router = APIRouter(prefix="/api/owners", tags=["owners"])

_USER_FIELDS = {"email", "first_name", "last_name", "phone"}
# The email is the login, so an owner changes it only through the staff.
_STAFF_ONLY = {"email", "notes"}


class _Stored:
    """The owner's fields from both tables, under one roof for `merge`."""

    def __init__(self, owner: Owner) -> None:
        for name in OwnerIn.model_fields:
            setattr(self, name, getattr(owner.user if name in _USER_FIELDS else owner, name))


def _check(owner: OwnerIn) -> None:
    if (owner.backup_contact_name is None) != (owner.backup_contact_phone is None):
        empty = "name" if owner.backup_contact_name is None else "phone"
        raise invalid({f"backup_contact_{empty}": "missing"})


async def _out(db: Db, owners: list[Owner], viewer: User) -> list[OwnerOut]:
    statuses = await invitations.statuses(db, [owner.user for owner in owners])
    return [
        OwnerOut(
            id=owner.id,
            user_id=owner.user_id,
            email=owner.user.email,
            first_name=owner.user.first_name,
            last_name=owner.user.last_name,
            phone=owner.user.phone or "",
            address=owner.address,
            city=owner.city,
            postal_code=owner.postal_code,
            backup_contact_name=owner.backup_contact_name,
            backup_contact_phone=owner.backup_contact_phone,
            phone_verified_at=owner.phone_verified_at,
            is_active=owner.user.is_active,
            invitation_status=statuses[owner.user_id],
            notes=None if viewer.role is Role.OWNER else owner.notes,
        )
        for owner in owners
    ]


@router.get("")
async def list_owners(
    db: Db, user: CurrentUser, page: PagingDep, q: Search = None
) -> Page[OwnerOut]:
    """Staff see everyone. An owner gets only their own record."""
    query = select(Owner).join(User, User.id == Owner.user_id)
    if user.role is Role.OWNER:
        query = query.where(Owner.user_id == user.id)
    if q:
        columns = (User.first_name, User.last_name, User.email, User.phone, Owner.city)
        query = query.where(matches(q, *columns))
    ids = query.with_only_columns(Owner.id).subquery()
    total = await db.scalar(select(func.count()).select_from(ids)) or 0
    rows = await db.scalars(
        query.order_by(User.last_name, User.first_name, Owner.id)
        .limit(page.limit)
        .offset(page.offset)
    )
    return Page(items=await _out(db, list(rows), user), total=total)


@router.post("", status_code=201)
async def create_owner(
    body: OwnerIn,
    db: Db,
    ip: ClientIp,
    actor: Annotated[User, Depends(require(Permission.RECORDS_MANAGE))],
) -> OwnerOut:
    """The account has no password yet. Send an invitation to let the owner set it."""
    _check(body)
    account = User(role=Role.OWNER, **body.model_dump(include=_USER_FIELDS))
    owner = Owner(user=account, **body.model_dump(exclude=_USER_FIELDS))
    db.add(owner)
    await save(db)
    details = {"owner_id": str(owner.id)}
    audit.record(db, "owner.created", actor_id=actor.id, ip=ip, details=details)
    await db.commit()
    return (await _out(db, [owner], actor))[0]


@router.get("/{owner_id}")
async def get_owner_details(owner_id: uuid.UUID, db: Db, user: CurrentUser) -> OwnerOut:
    return (await _out(db, [await get_owner(db, owner_id, user)], user))[0]


@router.patch("/{owner_id}")
async def update_owner(
    owner_id: uuid.UUID,
    body: OwnerPatch,  # type: ignore[valid-type]
    db: Db,
    user: CurrentUser,
    ip: ClientIp,
) -> OwnerOut:
    owner = await get_owner(db, owner_id, user, lock=True)
    if user.role is Role.OWNER and body.model_fields_set & _STAFF_ONLY:
        raise forbidden()
    merged = merge(OwnerIn, _Stored(owner), body)
    _check(merged)
    old_address = f"{owner.address}, {owner.city}"
    changed = apply(owner.user, merged.model_dump(include=_USER_FIELDS))
    changed += apply(owner, merged.model_dump(exclude=_USER_FIELDS))
    if "phone" in changed:
        owner.phone_verified_at = None
    await save(db)
    if "email" in changed:
        # They were sent to the old address.
        await invitations.discard(db, owner.user_id)
        await discard_reset_codes(db, owner.user_id)
    pet_ids = await db.scalars(select(Pet.id).where(Pet.owner_id == owner.id).order_by(Pet.id))
    for pet_id in list(pet_ids):
        new_address = f"{owner.address}, {owner.city}"
        await address_changed(db, pet_id, "OWNER", old_address, new_address)
    if changed:
        details = {"owner_id": str(owner.id), "fields": changed}
        audit.record(db, "owner.updated", actor_id=user.id, ip=ip, details=details)
    await db.commit()
    return (await _out(db, [owner], user))[0]
