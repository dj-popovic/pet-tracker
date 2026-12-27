import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Form, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select

from app.api.deps import ClientIp, CurrentUser, require
from app.db import Db
from app.errors import ApiError, forbidden, not_found
from app.models import Owner, Pet, PetPhoto, PetStatus, PhotoKind, Role, User
from app.schemas.common import Page, PagingDep, Search, invalid, merge
from app.schemas.pets import (
    PetCreate,
    PetFields,
    PetListItem,
    PetOut,
    PetOwnerOut,
    PetPatch,
    PhotoOut,
    PhotoPatch,
)
from app.services import audit, photos
from app.services.permissions import Permission
from app.services.records import address_changed, apply, get_pet, matches, pet_values, save

router = APIRouter(prefix="/api", tags=["pets"])

MAX_PHOTOS = 20


def _owner_out(owner: Owner) -> PetOwnerOut:
    user = owner.user
    return PetOwnerOut(
        id=owner.id,
        first_name=user.first_name,
        last_name=user.last_name,
        phone=user.phone or "",
        email=user.email,
    )


def _list_item(pet: Pet) -> PetListItem:
    primary = next((photo for photo in pet.photos if photo.is_primary), None)
    return PetListItem(
        id=pet.id,
        name=pet.name,
        species=pet.species,
        breed=pet.breed,
        status=pet.status,
        microchip_number=pet.microchip_number,
        owner=_owner_out(pet.owner),
        photo=photos.photo_out(primary) if primary else None,
    )


def _pet_out(pet: Pet) -> PetOut:
    computed = {
        "owner": _owner_out(pet.owner),
        "photos": [photos.photo_out(photo) for photo in pet.photos],
    }
    stored = {name: getattr(pet, name) for name in PetOut.model_fields if name not in computed}
    return PetOut.model_validate(stored | computed)


@router.get("/pets")
async def list_pets(
    db: Db,
    user: CurrentUser,
    page: PagingDep,
    q: Search = None,
    owner_id: uuid.UUID | None = None,
    status: PetStatus | None = None,
) -> Page[PetListItem]:
    """Staff see all pets, an owner only their own."""
    query = select(Pet).join(Owner, Owner.id == Pet.owner_id).join(User, User.id == Owner.user_id)
    if user.role is Role.OWNER:
        query = query.where(Owner.user_id == user.id)
    if owner_id:
        query = query.where(Pet.owner_id == owner_id)
    if status:
        query = query.where(Pet.status == status)
    if q:
        columns = (Pet.name, User.first_name, User.last_name, User.phone, Pet.microchip_number)
        query = query.where(matches(q, *columns))
    ids = query.with_only_columns(Pet.id).subquery()
    total = await db.scalar(select(func.count()).select_from(ids)) or 0
    rows = await db.scalars(query.order_by(Pet.name, Pet.id).limit(page.limit).offset(page.offset))
    return Page(items=[_list_item(pet) for pet in rows], total=total)


@router.post("/pets", status_code=201)
async def create_pet(
    body: PetCreate,
    db: Db,
    ip: ClientIp,
    actor: Annotated[User, Depends(require(Permission.RECORDS_MANAGE))],
) -> PetOut:
    values = pet_values(body, sent=body.model_fields_set)
    pet = Pet(**values)
    db.add(pet)
    await save(db)
    audit.record(db, "pet.created", actor_id=actor.id, ip=ip, details={"pet_id": str(pet.id)})
    await db.commit()
    await db.refresh(pet, ["owner", "vet_clinic", "photos"])
    return _pet_out(pet)


@router.get("/pets/{pet_id}")
async def get_pet_details(pet_id: uuid.UUID, db: Db, user: CurrentUser) -> PetOut:
    return _pet_out(await get_pet(db, pet_id, user))


@router.patch("/pets/{pet_id}")
async def update_pet(
    pet_id: uuid.UUID,
    body: PetPatch,  # type: ignore[valid-type]
    db: Db,
    user: CurrentUser,
    ip: ClientIp,
) -> PetOut:
    pet = await get_pet(db, pet_id, user, lock=True)
    sent = body.model_fields_set
    if user.role is Role.OWNER and "status" in sent:
        raise forbidden()
    merged = merge(PetFields, pet, body)
    if merged.status is not pet.status and PetStatus.LOST in (merged.status, pet.status):
        raise invalid({"status": "use_lost_report"})
    old_address = pet.residence_address
    changed = apply(pet, pet_values(merged, sent=sent))
    await save(db)
    await address_changed(db, pet.id, "PET", old_address, pet.residence_address)
    if changed:
        details = {"pet_id": str(pet.id), "fields": changed}
        audit.record(db, "pet.updated", actor_id=user.id, ip=ip, details=details)
    await db.commit()
    await db.refresh(pet, ["vet_clinic"])
    return _pet_out(pet)


# --- photos ----------------------------------------------------------------


@router.post("/pets/{pet_id}/photos", status_code=201)
async def upload_photo(
    pet_id: uuid.UUID,
    file: UploadFile,
    db: Db,
    user: CurrentUser,
    ip: ClientIp,
    kind: Annotated[PhotoKind | None, Form()] = None,
) -> PhotoOut:
    await get_pet(db, pet_id, user)
    data = await file.read(photos.MAX_BYTES + 1)
    if len(data) > photos.MAX_BYTES:
        raise ApiError(413, "photo_too_large", "The file is larger than 10 MB")
    key = await photos.store(data)
    try:
        # Locked only now, so that the slow part above does not hold up the pet.
        pet = await get_pet(db, pet_id, user, lock=True)
        await db.refresh(pet, ["photos"])
        if len(pet.photos) >= MAX_PHOTOS:
            raise ApiError(409, "too_many_photos", f"A pet can have {MAX_PHOTOS} photos")
        photo = PetPhoto(pet_id=pet.id, storage_key=key, kind=kind, is_primary=not pet.photos)
        db.add(photo)
        await db.flush()
        details = {"pet_id": str(pet_id), "photo_id": str(photo.id)}
        audit.record(db, "photo.added", actor_id=user.id, ip=ip, details=details)
        await db.commit()
    except BaseException:
        await photos.remove(key)
        raise
    return photos.photo_out(photo)


def _find_photo(pet: Pet, photo_id: uuid.UUID) -> PetPhoto:
    photo = next((photo for photo in pet.photos if photo.id == photo_id), None)
    if photo is None:
        raise not_found()
    return photo


async def _make_primary(db: Db, pet: Pet, chosen: PetPhoto) -> None:
    for photo in pet.photos:
        photo.is_primary = False
    # First, because the database allows only one.
    await db.flush()
    chosen.is_primary = True


@router.patch("/pets/{pet_id}/photos/{photo_id}")
async def update_photo(
    pet_id: uuid.UUID, photo_id: uuid.UUID, body: PhotoPatch, db: Db, user: CurrentUser
) -> PhotoOut:
    pet = await get_pet(db, pet_id, user, lock=True)
    await db.refresh(pet, ["photos"])
    photo = _find_photo(pet, photo_id)
    if "kind" in body.model_fields_set:
        photo.kind = body.kind
    if body.is_primary:
        await _make_primary(db, pet, photo)
    await db.commit()
    return photos.photo_out(photo)


@router.delete("/pets/{pet_id}/photos/{photo_id}", status_code=204)
async def delete_photo(
    pet_id: uuid.UUID, photo_id: uuid.UUID, db: Db, user: CurrentUser, ip: ClientIp
) -> None:
    pet = await get_pet(db, pet_id, user, lock=True)
    await db.refresh(pet, ["photos"])
    photo = _find_photo(pet, photo_id)
    rest = [other for other in pet.photos if other is not photo]
    if photo.is_primary and rest:
        await _make_primary(db, pet, rest[0])
    await db.delete(photo)
    details = {"pet_id": str(pet_id), "photo_id": str(photo_id)}
    audit.record(db, "photo.deleted", actor_id=user.id, ip=ip, details=details)
    await db.commit()
    await photos.remove(photo.storage_key)


@router.get("/photos/{photo_id}", response_class=FileResponse)
async def get_photo_file(
    photo_id: uuid.UUID,
    db: Db,
    exp: Annotated[int, Query()] = 0,
    sig: Annotated[str, Query(max_length=64)] = "",
    size: Literal["full", "thumb"] = "full",
) -> FileResponse:
    """No login: the signed link, given only to those who may see the pet, is the permission."""
    if not photos.signature_ok(photo_id, exp, sig):
        raise not_found()
    key = await db.scalar(select(PetPhoto.storage_key).where(PetPhoto.id == photo_id))
    path = photos.file_path(key, thumb=size == "thumb") if key else None
    if path is None or not path.is_file():
        raise not_found()
    return FileResponse(
        path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"}
    )
