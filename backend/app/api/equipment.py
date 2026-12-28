"""Devices, collars, who wears them, and service contracts."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import ClientIp, require
from app.clock import utcnow
from app.db import Db
from app.errors import ApiError, not_found
from app.models import (
    Collar,
    ContractStatus,
    Device,
    DeviceAssignment,
    EquipmentStatus,
    Invitation,
    Owner,
    Pet,
    PetStatus,
    PhotoKind,
    ServiceContract,
    StateReason,
    User,
)
from app.schemas.common import Page, PagingDep, Search, invalid, merge
from app.schemas.tracking import (
    AssignIn,
    AssignmentOut,
    CollarEdit,
    CollarIn,
    CollarOut,
    CollarPatch,
    ContractIn,
    ContractOut,
    ContractPatch,
    DeviceEdit,
    DeviceIn,
    DeviceOut,
    DevicePatch,
    ReturnIn,
)
from app.services import audit, perimeter
from app.services.live import notify, offline_at
from app.services.permissions import Permission
from app.services.records import apply, get_pet, matches, save
from app.services.traccar import TraccarDep, TraccarError
from app.services.tracking import register, rename

router = APIRouter(prefix="/api", tags=["equipment"])

Viewer = Annotated[User, Depends(require(Permission.EQUIPMENT_VIEW))]
Manager = Annotated[User, Depends(require(Permission.EQUIPMENT_MANAGE))]
Staff = Annotated[User, Depends(require(Permission.RECORDS_MANAGE))]


def _assignment_out(row: DeviceAssignment) -> AssignmentOut:
    user = row.pet.owner.user
    return AssignmentOut(
        id=row.id,
        pet_id=row.pet_id,
        pet_name=row.pet.name,
        owner_name=f"{user.first_name} {user.last_name}",
        device_id=row.device_id,
        imei=row.device.imei,
        collar=CollarOut.model_validate(row.collar) if row.collar else None,
        assigned_at=row.assigned_at,
        returned_at=row.returned_at,
        condition_out=row.condition_out,
        condition_in=row.condition_in,
        deposit_note=row.deposit_note,
    )


def _device_out(device: Device, assignment: DeviceAssignment | None) -> DeviceOut:
    computed = {
        "is_registered": device.traccar_device_id is not None,
        "offline_at": offline_at(device),
        "assignment": _assignment_out(assignment) if assignment else None,
    }
    stored = {
        name: getattr(device, name) for name in DeviceOut.model_fields if name not in computed
    }
    return DeviceOut.model_validate(stored | computed)


async def _active(db: Db, device_id: uuid.UUID) -> DeviceAssignment | None:
    return await db.scalar(
        select(DeviceAssignment).where(
            DeviceAssignment.device_id == device_id, DeviceAssignment.returned_at.is_(None)
        )
    )


async def _locked[M: (Device, Collar)](db: Db, model: type[M], row_id: uuid.UUID) -> M:
    row = await db.scalar(select(model).where(model.id == row_id).with_for_update(key_share=True))
    if row is None:
        raise not_found()
    return row


async def _forget_place(db: Db, pet_id: uuid.UUID, actor: User) -> None:
    """With another collar, or without one, the perimeter must not go on from the old place."""
    state = await perimeter.lock_state(db, pet_id)
    if state:
        await perimeter.reset(db, state, StateReason.COLLAR_CHANGED, changed_by=actor.id)


def _check_status(current: EquipmentStatus, new: EquipmentStatus) -> None:
    if new is not current and EquipmentStatus.ASSIGNED in (new, current):
        raise invalid({"status": "use_assignment"})


# --- devices ---------------------------------------------------------------


@router.get("/devices")
async def list_devices(
    db: Db,
    _: Viewer,
    page: PagingDep,
    q: Search = None,
    status: EquipmentStatus | None = None,
    pet_id: uuid.UUID | None = None,
) -> Page[DeviceOut]:
    """`pet_id`: the device that the pet wears now."""
    active = DeviceAssignment.returned_at.is_(None)
    query = (
        select(Device, DeviceAssignment)
        .join(DeviceAssignment, (DeviceAssignment.device_id == Device.id) & active, isouter=True)
        .join(Pet, Pet.id == DeviceAssignment.pet_id, isouter=True)
        .join(Owner, Owner.id == Pet.owner_id, isouter=True)
        .join(User, User.id == Owner.user_id, isouter=True)
    )
    if status:
        query = query.where(Device.status == status)
    if pet_id:
        query = query.where(DeviceAssignment.pet_id == pet_id)
    if q:
        columns = (Device.imei, Device.tracker_id, Device.model, Device.sim_phone, Pet.name)
        query = query.where(matches(q, *columns, User.first_name, User.last_name))
    ids = query.with_only_columns(Device.id).subquery()
    total = await db.scalar(select(func.count()).select_from(ids)) or 0
    rows = await db.execute(query.order_by(Device.imei).limit(page.limit).offset(page.offset))
    return Page(items=[_device_out(device, row) for device, row in rows.unique()], total=total)


@router.post("/devices", status_code=201)
async def create_device(
    body: DeviceIn, db: Db, actor: Manager, ip: ClientIp, traccar: TraccarDep
) -> DeviceOut:
    device = Device(**body.model_dump())
    db.add(device)
    await save(db)
    # If Traccar is down the device is still saved, and the worker registers it later.
    await register(db, traccar, device)
    details = {"device_id": str(device.id)}
    audit.record(db, "device.created", actor_id=actor.id, ip=ip, details=details)
    await db.commit()
    return _device_out(device, None)


@router.get("/devices/{device_id}")
async def get_device(device_id: uuid.UUID, db: Db, _: Viewer) -> DeviceOut:
    device = await db.get(Device, device_id)
    if device is None:
        raise not_found()
    return _device_out(device, await _active(db, device_id))


@router.patch("/devices/{device_id}")
async def update_device(
    device_id: uuid.UUID,
    body: DevicePatch,  # type: ignore[valid-type]
    db: Db,
    actor: Manager,
    ip: ClientIp,
    traccar: TraccarDep,
) -> DeviceOut:
    device = await _locked(db, Device, device_id)
    merged = merge(DeviceEdit, device, body)
    _check_status(device.status, merged.status)
    changed = apply(device, merged.model_dump())
    await save(db)
    if "tracker_id" in changed:
        await rename(traccar, device)
    active = await _active(db, device_id)
    if changed:
        details = {"device_id": str(device.id), "fields": changed}
        audit.record(db, "device.updated", actor_id=actor.id, ip=ip, details=details)
        if active:
            await notify(db, active.pet_id)
    await db.commit()
    return _device_out(device, active)


@router.delete("/devices/{device_id}", status_code=204)
async def delete_device(
    device_id: uuid.UUID, db: Db, actor: Manager, ip: ClientIp, traccar: TraccarDep
) -> None:
    """For a mistake in the IMEI. A device that was ever used is retired instead."""
    device = await _locked(db, Device, device_id)
    traccar_id = device.traccar_device_id
    await db.delete(device)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise ApiError(409, "device_in_use", "The device was already handed out") from None
    if traccar_id is not None:
        try:
            await traccar.delete(traccar_id)
        except TraccarError:
            raise ApiError(502, "traccar_unavailable", "Traccar does not answer") from None
    details = {"device_id": str(device_id)}
    audit.record(db, "device.deleted", actor_id=actor.id, ip=ip, details=details)
    await db.commit()


@router.get("/devices/{device_id}/assignments")
async def list_device_assignments(
    device_id: uuid.UUID, db: Db, _: Viewer, page: PagingDep
) -> Page[AssignmentOut]:
    query = select(DeviceAssignment).where(DeviceAssignment.device_id == device_id)
    total = await db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = await db.scalars(
        query.order_by(DeviceAssignment.assigned_at.desc()).limit(page.limit).offset(page.offset)
    )
    return Page(items=[_assignment_out(row) for row in rows], total=total)


@router.post("/devices/{device_id}/assign", status_code=201)
async def assign_device(
    device_id: uuid.UUID, body: AssignIn, db: Db, actor: Manager, ip: ClientIp
) -> DeviceOut:
    """Tracking starts here."""
    device = await _locked(db, Device, device_id)
    if device.status is not EquipmentStatus.IN_STOCK:
        raise ApiError(409, "device_not_available", "The device is not in stock")
    pet = await db.scalar(
        select(Pet).where(Pet.id == body.pet_id).with_for_update(of=Pet, key_share=True)
    )
    if pet is None:
        raise invalid({"pet_id": "not_found"})
    if pet.status in (PetStatus.INACTIVE, PetStatus.DECEASED):
        raise ApiError(409, "pet_not_active", "The pet is not active")
    if not any(photo.kind is PhotoKind.FULL_BODY for photo in pet.photos):
        raise ApiError(409, "full_body_photo_required", "Add a photo of the whole animal first")
    worn = select(DeviceAssignment.id).where(
        DeviceAssignment.pet_id == pet.id, DeviceAssignment.returned_at.is_(None)
    )
    if await db.scalar(worn):
        raise ApiError(409, "pet_has_device", "The pet already wears a device")
    if body.collar_id:
        collar = await db.scalar(
            select(Collar).where(Collar.id == body.collar_id).with_for_update(key_share=True)
        )
        if collar is None:
            raise invalid({"collar_id": "not_found"})
        if collar.status is not EquipmentStatus.IN_STOCK:
            raise ApiError(409, "collar_not_available", "The collar is not in stock")
        collar.status = EquipmentStatus.ASSIGNED
    device.status = EquipmentStatus.ASSIGNED
    row = DeviceAssignment(device_id=device.id, assigned_at=utcnow(), **body.model_dump())
    db.add(row)
    await db.flush()
    details = {"device_id": str(device.id), "pet_id": str(pet.id), "assignment_id": str(row.id)}
    audit.record(db, "device.assigned", actor_id=actor.id, ip=ip, details=details)
    await _forget_place(db, pet.id, actor)
    await notify(db, pet.id)
    await db.commit()
    return _device_out(device, await _active(db, device.id))


@router.post("/devices/{device_id}/return")
async def return_device(
    device_id: uuid.UUID, body: ReturnIn, db: Db, actor: Manager, ip: ClientIp
) -> DeviceOut:
    """Tracking ends here. The history stays with the pet."""
    device = await _locked(db, Device, device_id)
    row = await _active(db, device.id)
    if row is None:
        raise ApiError(409, "device_not_assigned", "Nobody wears this device")
    row.returned_at = utcnow()
    row.condition_in = body.condition_in
    device.status = body.status
    if row.collar_id:
        (await _locked(db, Collar, row.collar_id)).status = body.status
    details = {"device_id": str(device.id), "pet_id": str(row.pet_id), "assignment_id": str(row.id)}
    audit.record(db, "device.returned", actor_id=actor.id, ip=ip, details=details)
    await _forget_place(db, row.pet_id, actor)
    await notify(db, row.pet_id)
    await db.commit()
    return _device_out(device, None)


# --- collars ---------------------------------------------------------------


@router.get("/collars")
async def list_collars(
    db: Db, _: Viewer, page: PagingDep, q: Search = None, status: EquipmentStatus | None = None
) -> Page[CollarOut]:
    query = select(Collar)
    if status:
        query = query.where(Collar.status == status)
    if q:
        query = query.where(matches(q, Collar.inventory_code, Collar.size))
    total = await db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = await db.scalars(
        query.order_by(Collar.inventory_code).limit(page.limit).offset(page.offset)
    )
    return Page(items=[CollarOut.model_validate(row) for row in rows], total=total)


@router.post("/collars", status_code=201)
async def create_collar(body: CollarIn, db: Db, actor: Manager, ip: ClientIp) -> CollarOut:
    collar = Collar(**body.model_dump())
    db.add(collar)
    await save(db)
    details = {"collar_id": str(collar.id)}
    audit.record(db, "collar.created", actor_id=actor.id, ip=ip, details=details)
    await db.commit()
    return CollarOut.model_validate(collar)


@router.get("/collars/{collar_id}")
async def get_collar(collar_id: uuid.UUID, db: Db, _: Viewer) -> CollarOut:
    collar = await db.get(Collar, collar_id)
    if collar is None:
        raise not_found()
    return CollarOut.model_validate(collar)


@router.patch("/collars/{collar_id}")
async def update_collar(
    collar_id: uuid.UUID,
    body: CollarPatch,  # type: ignore[valid-type]
    db: Db,
    actor: Manager,
    ip: ClientIp,
) -> CollarOut:
    collar = await _locked(db, Collar, collar_id)
    merged = merge(CollarEdit, collar, body)
    _check_status(collar.status, merged.status)
    changed = apply(collar, merged.model_dump())
    await save(db)
    if changed:
        details = {"collar_id": str(collar.id), "fields": changed}
        audit.record(db, "collar.updated", actor_id=actor.id, ip=ip, details=details)
    await db.commit()
    return CollarOut.model_validate(collar)


@router.delete("/collars/{collar_id}", status_code=204)
async def delete_collar(collar_id: uuid.UUID, db: Db, actor: Manager, ip: ClientIp) -> None:
    await db.delete(await _locked(db, Collar, collar_id))
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise ApiError(409, "collar_in_use", "The collar was already handed out") from None
    details = {"collar_id": str(collar_id)}
    audit.record(db, "collar.deleted", actor_id=actor.id, ip=ip, details=details)
    await db.commit()


# --- contracts -------------------------------------------------------------


def _contract_values(contract: ContractIn) -> dict[str, Any]:
    if contract.ends_on and contract.ends_on < contract.starts_on:
        raise invalid({"ends_on": "before_start"})
    if contract.status is ContractStatus.ENDED and contract.ends_on is None:
        raise invalid({"ends_on": "missing"})
    return contract.model_dump()


@router.get("/pets/{pet_id}/contracts")
async def list_contracts(
    pet_id: uuid.UUID, db: Db, actor: Staff, page: PagingDep
) -> Page[ContractOut]:
    await get_pet(db, pet_id, actor)
    query = select(ServiceContract).where(ServiceContract.pet_id == pet_id)
    total = await db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = await db.scalars(
        query.order_by(ServiceContract.starts_on.desc(), ServiceContract.created_at.desc())
        .limit(page.limit)
        .offset(page.offset)
    )
    return Page(items=[ContractOut.model_validate(row) for row in rows], total=total)


@router.post("/pets/{pet_id}/contracts", status_code=201)
async def create_contract(
    pet_id: uuid.UUID, body: ContractIn, db: Db, actor: Staff, ip: ClientIp
) -> ContractOut:
    pet = await get_pet(db, pet_id, actor)
    accepted = await db.scalar(
        select(func.max(Invitation.accepted_at)).where(Invitation.user_id == pet.owner.user_id)
    )
    contract = ServiceContract(
        owner_id=pet.owner_id,
        pet_id=pet.id,
        terms_accepted_at=accepted,
        **_contract_values(body),
    )
    db.add(contract)
    await save(db)
    details = {"pet_id": str(pet_id), "contract_id": str(contract.id)}
    audit.record(db, "contract.created", actor_id=actor.id, ip=ip, details=details)
    await db.commit()
    return ContractOut.model_validate(contract)


@router.patch("/pets/{pet_id}/contracts/{contract_id}")
async def update_contract(
    pet_id: uuid.UUID,
    contract_id: uuid.UUID,
    body: ContractPatch,  # type: ignore[valid-type]
    db: Db,
    actor: Staff,
    ip: ClientIp,
) -> ContractOut:
    contract = await db.scalar(
        select(ServiceContract)
        .where(ServiceContract.id == contract_id, ServiceContract.pet_id == pet_id)
        .with_for_update()
    )
    if contract is None:
        raise not_found()
    changed = apply(contract, _contract_values(merge(ContractIn, contract, body)))
    await save(db)
    if changed:
        details = {"pet_id": str(pet_id), "contract_id": str(contract.id), "fields": changed}
        audit.record(db, "contract.updated", actor_id=actor.id, ip=ip, details=details)
    await db.commit()
    return ContractOut.model_validate(contract)
