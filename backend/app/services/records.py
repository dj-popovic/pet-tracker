"""Owners, pets and operator tasks: loading with a permission check, and their rules."""

import uuid
from datetime import date
from typing import Any, Literal

from sqlalchemy import ColumnElement, String, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import local_today
from app.errors import ApiError, not_found
from app.models import OperatorTask, Owner, Pet, TaskType, User
from app.schemas.common import invalid
from app.schemas.pets import PetIn
from app.services.permissions import Permission, ensure_access

_LOCAL_LETTERS = ("čćžšđ", "cczsd")

# Database constraint -> what the client gets.
_CONFLICTS = {
    "uq_users_email_lower": ("email_taken", "email"),
    "uq_pets_microchip_number": ("microchip_taken", "microchip_number"),
    "uq_devices_imei": ("imei_taken", "imei"),
    "uq_devices_tracker_id": ("tracker_id_taken", "tracker_id"),
    "uq_collars_inventory_code": ("inventory_code_taken", "inventory_code"),
    "uq_service_contracts_current": ("contract_exists", "status"),
}
_MISSING_REFERENCES = {
    "fk_pets_vet_clinic_id": "vet_clinic_id",
    "fk_vet_services_vet_clinic_id": "vet_clinic_id",
    "fk_pets_owner_id": "owner_id",
}


def matches(query: str, *columns: Any) -> ColumnElement[bool]:
    """Every word must be found in some column. "Saric" finds "Šarić"."""
    text = func.concat_ws(" ", *(func.cast(column, String) for column in columns))
    folded = func.translate(func.lower(text), *_LOCAL_LETTERS)
    table = str.maketrans(*_LOCAL_LETTERS)
    condition: ColumnElement[bool] | None = None
    for word in query.lower().translate(table).split():
        found = folded.contains(word, autoescape=True)
        condition = found if condition is None else condition & found
    return condition if condition is not None else func.true()


async def save(db: AsyncSession) -> None:
    """Flush, turning broken constraints into errors that the form can show."""
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        name = getattr(getattr(exc.orig, "diag", None), "constraint_name", None)
        if name in _CONFLICTS:
            code, field = _CONFLICTS[name]
            raise ApiError(409, code, "Already in use", fields={field: code}) from None
        if name in _MISSING_REFERENCES:
            raise invalid({_MISSING_REFERENCES[name]: "not_found"}) from None
        raise


async def get_owner(
    db: AsyncSession, owner_id: uuid.UUID, user: User, *, lock: bool = False
) -> Owner:
    query = select(Owner).where(Owner.id == owner_id)
    owner = await db.scalar(query.with_for_update(key_share=True) if lock else query)
    if owner is None:
        raise not_found()
    ensure_access(user.role, user.id, Permission.PET_EDIT, resource_owner_id=owner.user_id)
    return owner


async def get_pet(
    db: AsyncSession,
    pet_id: uuid.UUID,
    user: User,
    permission: Permission = Permission.PET_EDIT,
    *,
    lock: bool = False,
) -> Pet:
    query = select(Pet).where(Pet.id == pet_id)
    if lock:
        # NO KEY: rows that point to the pet, such as alarms, can still be added meanwhile.
        query = query.with_for_update(of=Pet, key_share=True).execution_options(
            populate_existing=True
        )
    pet = await db.scalar(query)
    if pet is None:
        raise not_found()
    ensure_access(user.role, user.id, permission, resource_owner_id=pet.owner.user_id)
    return pet


def months_before(day: date, months: int) -> date:
    year, month = divmod(day.year * 12 + day.month - 1 - months, 12)
    # The 1st: the day is not known anyway, and it exists in every month.
    return date(year, month + 1, 1)


def pet_values(pet: PetIn, *, sent: set[str]) -> dict[str, Any]:
    """Check the rules that span several fields and return the columns to store."""
    today = local_today()
    errors: dict[str, str] = {}
    # Not `model_dump`, which would turn the point on the map into a plain dict.
    values = dict(pet)
    months = values.pop("approximate_age_months")
    if months is not None:
        if "birth_date" in sent and pet.birth_date:
            errors["approximate_age_months"] = "birth_date_given"
        values["birth_date"] = months_before(today, months)
        values["birth_date_is_approximate"] = True
    elif "birth_date" in sent:
        values["birth_date_is_approximate"] = False

    if pet.is_microchipped and not pet.microchip_number:
        errors["microchip_number"] = "missing"
    if not pet.is_microchipped:
        for field in ("microchip_number", "microchipped_at"):
            if values[field]:
                errors[field] = "not_microchipped"
    for field in ("birth_date", "microchipped_at", "rabies_vaccinated_at"):
        if values[field] and values[field] > today:
            errors[field] = "in_future"
    if (
        pet.rabies_vaccinated_at
        and pet.rabies_valid_until
        and pet.rabies_valid_until <= pet.rabies_vaccinated_at
    ):
        errors["rabies_valid_until"] = "before_start"
    if errors:
        raise invalid(errors)
    return values


async def address_changed(
    db: AsyncSession, pet_id: uuid.UUID, source: Literal["PET", "OWNER"], old: str, new: str
) -> None:
    """Ask an operator to check the perimeter. The perimeter itself never moves on its own."""
    if old == new:
        return
    # One task per pet, also when two addresses change at the same time.
    await db.execute(select(Pet.id).where(Pet.id == pet_id).with_for_update(key_share=True))
    task = await db.scalar(
        select(OperatorTask).where(
            OperatorTask.pet_id == pet_id,
            OperatorTask.type == TaskType.CHECK_PERIMETER,
            OperatorTask.completed_at.is_(None),
        )
    )
    change = {"source": source, "old": old, "new": new}
    if task:
        task.details = {"changes": [*task.details["changes"], change]}
    else:
        db.add(
            OperatorTask(
                type=TaskType.CHECK_PERIMETER, pet_id=pet_id, details={"changes": [change]}
            )
        )


def apply(target: object, values: dict[str, Any]) -> list[str]:
    """Set the values and return the names of those that changed."""
    changed = [key for key, value in values.items() if getattr(target, key) != value]
    for key in changed:
        setattr(target, key, values[key])
    return changed
