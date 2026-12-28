"""An owner's personal data: a copy of all of it, and its deletion."""

import csv
import io
import json
import re
import tempfile
import uuid
import zipfile
from datetime import date, datetime
from decimal import Decimal
from typing import IO, Any

from pydantic import BaseModel
from sqlalchemy import delete, func, inspect, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.errors import ApiError
from app.models import (
    Alarm,
    AlarmEvent,
    AuditLog,
    Base,
    DeviceAssignment,
    EscalationStep,
    Invitation,
    LostReport,
    Notification,
    Owner,
    Perimeter,
    PerimeterState,
    PerimeterStateLog,
    Pet,
    PetPhoto,
    Position,
    ServiceContract,
    User,
    VetService,
)
from app.services import photos, traccar_db

# Technical, or about how our staff works.
_LEFT_OUT = {
    User: {"password_hash", "totp_secret", "totp_enabled_at", "totp_last_step"},
    Owner: {"notes"},
    Invitation: {"code_hash", "invited_by_id"},
    PetPhoto: {"storage_key"},
}


def _plain(value: Any) -> Any:
    if isinstance(value, BaseModel):
        return value.model_dump()
    if isinstance(value, list):
        return [_plain(item) for item in value]
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, uuid.UUID | Decimal):
        return str(value)
    return value


def _row(record: Base) -> dict[str, Any]:
    left_out = _LEFT_OUT.get(type(record), set())
    names = [attr.key for attr in inspect(type(record)).column_attrs if attr.key not in left_out]
    return {name: _plain(getattr(record, name)) for name in names}


async def _rows(db: AsyncSession, model: type[Base], condition: Any) -> list[dict[str, Any]]:
    rows = await db.scalars(select(model).where(condition).order_by(model.created_at))
    return [_row(row) for row in rows.unique()]


def _file_name(pet: Pet) -> str:
    return re.sub(r"\W+", "-", pet.name).strip("-") + f"-{str(pet.id)[:8]}"


async def _write_positions(db: AsyncSession, archive: zipfile.ZipFile, pet: Pet) -> None:
    with archive.open(f"kretanje/{_file_name(pet)}.csv", "w", force_zip64=True) as raw:
        text = io.TextIOWrapper(raw, "utf-8-sig", newline="")
        table = csv.writer(text)
        table.writerow(["fix_time", "lat", "lon", "accuracy_m", "speed_kmh", "battery_percent"])
        rows = await db.stream_scalars(
            select(Position)
            .where(Position.pet_id == pet.id)
            .order_by(Position.fix_time)
            .execution_options(yield_per=1000)
        )
        async for row in rows:
            place = (row.location.lat, row.location.lon)
            others = (row.accuracy_m, row.speed_kmh, row.battery_percent)
            table.writerow([row.fix_time.isoformat(), *place, *others])
        text.flush()
        text.detach()


def _write_photos(archive: zipfile.ZipFile, pet: Pet) -> None:
    for photo in pet.photos:
        path = photos.file_path(photo.storage_key, thumb=False)
        if path.exists():
            archive.write(path, f"slike/{_file_name(pet)}/{photo.id}.jpg")


async def export(db: AsyncSession, user: User) -> IO[bytes]:
    """A ZIP with everything that we keep about the owner and their pets, from its start."""
    owner = await db.scalar(select(Owner).where(Owner.user_id == user.id))
    pets = list(await db.scalars(select(Pet).where(Pet.owner.has(user_id=user.id))))
    ids = [pet.id for pet in pets]
    alarms = select(Alarm.id).where(Alarm.pet_id.in_(ids))
    data: dict[str, Any] = {
        "created_at": utcnow().isoformat(),
        "account": _row(user),
        "owner": _row(owner) if owner else None,
        "pets": [_row(pet) for pet in pets],
        "photos": await _rows(db, PetPhoto, PetPhoto.pet_id.in_(ids)),
        "vet_services": await _rows(db, VetService, VetService.pet_id.in_(ids)),
        "contracts": await _rows(db, ServiceContract, ServiceContract.pet_id.in_(ids)),
        "invitations": await _rows(db, Invitation, Invitation.user_id == user.id),
        "collars_worn": await _rows(db, DeviceAssignment, DeviceAssignment.pet_id.in_(ids)),
        "perimeters": await _rows(db, Perimeter, Perimeter.pet_id.in_(ids)),
        "perimeter_changes": await _rows(db, PerimeterStateLog, PerimeterStateLog.pet_id.in_(ids)),
        "alarms": await _rows(db, Alarm, Alarm.pet_id.in_(ids)),
        "alarm_events": await _rows(db, AlarmEvent, AlarmEvent.alarm_id.in_(alarms)),
        "messages": await _rows(db, Notification, Notification.user_id == user.id),
        "lost_reports": await _rows(db, LostReport, LostReport.pet_id.in_(ids)),
        "activity": await _rows(db, AuditLog, AuditLog.actor_id == user.id),
    }
    # On the disk when it is large.
    file: IO[bytes] = tempfile.SpooledTemporaryFile(max_size=5_000_000)
    with zipfile.ZipFile(file, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("podaci.json", json.dumps(data, ensure_ascii=False, indent=2))
        for pet in pets:
            await _write_positions(db, archive, pet)
            _write_photos(archive, pet)
    file.seek(0)
    return file


async def erase(db: AsyncSession, user_id: uuid.UUID) -> list[str]:
    """Deletes the owner, the pets and everything about them. Cannot be undone.

    Returns the photos, whose files the caller removes after the commit.
    """
    owner = await db.scalar(select(Owner).where(Owner.user_id == user_id).with_for_update())
    if owner is None:
        raise ApiError(409, "already_erased", "The data has already been deleted")
    ids = list(await db.scalars(select(Pet.id).where(Pet.owner_id == owner.id).with_for_update()))
    worn = list(await db.scalars(select(DeviceAssignment).where(DeviceAssignment.pet_id.in_(ids))))
    if any(row.returned_at is None for row in worn):
        raise ApiError(409, "device_not_returned", "The pet still wears our collar")
    keys = list(await db.scalars(select(PetPhoto.storage_key).where(PetPhoto.pet_id.in_(ids))))
    # First, because it can be repeated if something below fails.
    for row in worn:
        if row.device.traccar_device_id is not None and row.returned_at:
            await traccar_db.delete_device_history(
                row.device.traccar_device_id, row.assigned_at, row.returned_at
            )
    alarms = select(Alarm.id).where(Alarm.pet_id.in_(ids))
    for query in (
        delete(Notification).where(
            or_(Notification.alarm_id.in_(alarms), Notification.user_id == user_id)
        ),
        delete(EscalationStep).where(EscalationStep.alarm_id.in_(alarms)),
        delete(AlarmEvent).where(AlarmEvent.alarm_id.in_(alarms)),
        delete(Alarm).where(Alarm.pet_id.in_(ids)),
        delete(Position).where(Position.pet_id.in_(ids)),
        delete(PerimeterStateLog).where(PerimeterStateLog.pet_id.in_(ids)),
        delete(PerimeterState).where(PerimeterState.pet_id.in_(ids)),
        delete(Perimeter).where(Perimeter.pet_id.in_(ids)),
        delete(LostReport).where(LostReport.pet_id.in_(ids)),
        delete(ServiceContract).where(ServiceContract.owner_id == owner.id),
        delete(DeviceAssignment).where(DeviceAssignment.pet_id.in_(ids)),
        # Their photos, vet services and tasks go with them.
        delete(Pet).where(Pet.owner_id == owner.id),
        delete(Owner).where(Owner.id == owner.id),
        # The rows stay without the person: an address is personal data too.
        update(AuditLog).where(AuditLog.actor_id == user_id).values(ip=None),
        delete(User).where(User.id == user_id),
    ):
        await db.execute(query.execution_options(synchronize_session=False))
    db.expunge_all()
    return keys


async def count_positions(db: AsyncSession, user_id: uuid.UUID) -> int:
    pets = select(Pet.id).where(Pet.owner.has(user_id=user_id))
    query = select(func.count()).select_from(Position).where(Position.pet_id.in_(pets))
    return await db.scalar(query) or 0
