import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import ClientIp, CurrentUser, require
from app.clock import local_today
from app.db import Db
from app.errors import ApiError, not_found
from app.models import User, VetClinic, VetService
from app.schemas.common import Page, PagingDep, Search, invalid, merge
from app.schemas.vets import (
    ClinicIn,
    ClinicOut,
    ClinicPatch,
    VetServiceIn,
    VetServiceOut,
    VetServicePatch,
)
from app.services import audit
from app.services.permissions import Permission
from app.services.records import apply, get_pet, matches, save

router = APIRouter(prefix="/api", tags=["vets"])

Staff = Annotated[User, Depends(require(Permission.RECORDS_MANAGE))]


# --- clinics ---------------------------------------------------------------


async def _clinic(db: Db, clinic_id: uuid.UUID) -> VetClinic:
    clinic = await db.get(VetClinic, clinic_id)
    if clinic is None:
        raise not_found()
    return clinic


@router.get("/vet-clinics")
async def list_clinics(
    db: Db, _: CurrentUser, page: PagingDep, q: Search = None
) -> Page[ClinicOut]:
    """Owners see the list too, to choose their pet's clinic."""
    query = select(VetClinic)
    if q:
        columns = (VetClinic.name, VetClinic.city, VetClinic.address, VetClinic.phone)
        query = query.where(matches(q, *columns))
    total = await db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = await db.scalars(
        query.order_by(VetClinic.name, VetClinic.id).limit(page.limit).offset(page.offset)
    )
    return Page(items=[ClinicOut.model_validate(row) for row in rows], total=total)


@router.post("/vet-clinics", status_code=201)
async def create_clinic(body: ClinicIn, db: Db, actor: Staff, ip: ClientIp) -> ClinicOut:
    clinic = VetClinic(**body.model_dump())
    db.add(clinic)
    await save(db)
    details = {"clinic_id": str(clinic.id)}
    audit.record(db, "clinic.created", actor_id=actor.id, ip=ip, details=details)
    await db.commit()
    return ClinicOut.model_validate(clinic)


@router.get("/vet-clinics/{clinic_id}")
async def get_clinic(clinic_id: uuid.UUID, db: Db, _: CurrentUser) -> ClinicOut:
    return ClinicOut.model_validate(await _clinic(db, clinic_id))


@router.patch("/vet-clinics/{clinic_id}")
async def update_clinic(
    clinic_id: uuid.UUID,
    body: ClinicPatch,  # type: ignore[valid-type]
    db: Db,
    actor: Staff,
    ip: ClientIp,
) -> ClinicOut:
    clinic = await _clinic(db, clinic_id)
    changed = apply(clinic, merge(ClinicIn, clinic, body).model_dump())
    if changed:
        details = {"clinic_id": str(clinic.id), "fields": changed}
        audit.record(db, "clinic.updated", actor_id=actor.id, ip=ip, details=details)
    await db.commit()
    return ClinicOut.model_validate(clinic)


@router.delete("/vet-clinics/{clinic_id}", status_code=204)
async def delete_clinic(clinic_id: uuid.UUID, db: Db, actor: Staff, ip: ClientIp) -> None:
    await db.delete(await _clinic(db, clinic_id))
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise ApiError(409, "clinic_in_use", "Pets or services refer to this clinic") from None
    details = {"clinic_id": str(clinic_id)}
    audit.record(db, "clinic.deleted", actor_id=actor.id, ip=ip, details=details)
    await db.commit()


# --- services that a pet received ------------------------------------------


def _check(service: VetServiceIn) -> None:
    if service.performed_at > local_today():
        raise invalid({"performed_at": "in_future"})
    if service.next_due_at and service.next_due_at <= service.performed_at:
        raise invalid({"next_due_at": "before_start"})


async def _service(db: Db, pet_id: uuid.UUID, service_id: uuid.UUID, user: User) -> VetService:
    await get_pet(db, pet_id, user)
    service = await db.scalar(
        select(VetService).where(VetService.id == service_id, VetService.pet_id == pet_id)
    )
    if service is None:
        raise not_found()
    return service


@router.get("/pets/{pet_id}/vet-services")
async def list_vet_services(
    pet_id: uuid.UUID, db: Db, user: CurrentUser, page: PagingDep
) -> Page[VetServiceOut]:
    await get_pet(db, pet_id, user)
    query = select(VetService).where(VetService.pet_id == pet_id)
    total = await db.scalar(
        select(func.count()).select_from(VetService).where(VetService.pet_id == pet_id)
    )
    rows = await db.scalars(
        query.order_by(VetService.performed_at.desc(), VetService.created_at.desc())
        .limit(page.limit)
        .offset(page.offset)
    )
    return Page(items=[VetServiceOut.model_validate(row) for row in rows], total=total or 0)


@router.post("/pets/{pet_id}/vet-services", status_code=201)
async def create_vet_service(
    pet_id: uuid.UUID, body: VetServiceIn, db: Db, user: CurrentUser, ip: ClientIp
) -> VetServiceOut:
    pet = await get_pet(db, pet_id, user)
    _check(body)
    service = VetService(pet_id=pet.id, **body.model_dump())
    db.add(service)
    await save(db)
    details = {"pet_id": str(pet_id), "service_id": str(service.id)}
    audit.record(db, "vet_service.created", actor_id=user.id, ip=ip, details=details)
    await db.commit()
    await db.refresh(service, ["clinic"])
    return VetServiceOut.model_validate(service)


@router.patch("/pets/{pet_id}/vet-services/{service_id}")
async def update_vet_service(
    pet_id: uuid.UUID,
    service_id: uuid.UUID,
    body: VetServicePatch,  # type: ignore[valid-type]
    db: Db,
    user: CurrentUser,
    ip: ClientIp,
) -> VetServiceOut:
    service = await _service(db, pet_id, service_id, user)
    merged = merge(VetServiceIn, service, body)
    _check(merged)
    changed = apply(service, merged.model_dump())
    await save(db)
    if changed:
        details = {"pet_id": str(pet_id), "service_id": str(service.id), "fields": changed}
        audit.record(db, "vet_service.updated", actor_id=user.id, ip=ip, details=details)
    await db.commit()
    await db.refresh(service, ["clinic"])
    return VetServiceOut.model_validate(service)


@router.delete("/pets/{pet_id}/vet-services/{service_id}", status_code=204)
async def delete_vet_service(
    pet_id: uuid.UUID, service_id: uuid.UUID, db: Db, user: CurrentUser, ip: ClientIp
) -> None:
    await db.delete(await _service(db, pet_id, service_id, user))
    details = {"pet_id": str(pet_id), "service_id": str(service_id)}
    audit.record(db, "vet_service.deleted", actor_id=user.id, ip=ip, details=details)
    await db.commit()
