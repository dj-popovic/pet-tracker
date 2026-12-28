"""An owner's request for a copy of their data or for its deletion, and how an admin handles it."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from starlette.background import BackgroundTask

from app.api.deps import ClientIp, CurrentUser, require
from app.clock import local_today, utcnow
from app.db import Db
from app.errors import ApiError, forbidden, not_found
from app.models import (
    Channel,
    DataRequest,
    DataRequestKind,
    DataRequestStatus,
    DeviceAssignment,
    Owner,
    Pet,
    Role,
    User,
)
from app.schemas.admin import DataRequestCloseIn, DataRequestDetailsOut, DataRequestOut
from app.schemas.auth import PasswordIn
from app.schemas.common import Page, PagingDep
from app.services import audit, auth, personal_data, photos
from app.services.messages import person, send
from app.services.permissions import Permission

router = APIRouter(prefix="/api", tags=["personal data"])

Admin = Annotated[User, Depends(require(Permission.USER_MANAGE))]

_ASKED = {
    DataRequestKind.EXPORT: ("data.export_requested", "Zahtev za izvoz podataka"),
    DataRequestKind.DELETION: ("data.deletion_requested", "Zahtev za brisanje podataka"),
}


# --- the owner -------------------------------------------------------------


async def _ask(db: Db, user: User, kind: DataRequestKind, ip: str) -> DataRequest:
    """Idempotent: while one is open, there is no second one."""
    # One at a time per user.
    await db.execute(select(User.id).where(User.id == user.id).with_for_update(key_share=True))
    row = await db.scalar(
        select(DataRequest).where(
            DataRequest.user_id == user.id,
            DataRequest.kind == kind,
            DataRequest.status == DataRequestStatus.OPEN,
        )
    )
    if row:
        return row
    row = DataRequest(user_id=user.id, kind=kind, status=DataRequestStatus.OPEN)
    db.add(row)
    action, title = _ASKED[kind]
    audit.record(db, action, actor_id=user.id, ip=ip)
    admins = await db.scalars(select(User).where(User.role == Role.ADMIN, User.is_active))
    # Without the name: this message stays after the data is deleted.
    body = "Otvorite Zadaci, pa „Zahtevi vlasnika“. Rok za odgovor je 30 dana."
    send(db, Channel.PUSH, [person(admin) for admin in admins], title, body)
    await db.commit()
    return row


@router.get("/me/data-requests")
async def list_my_data_requests(db: Db, user: CurrentUser) -> list[DataRequestOut]:
    rows = await db.scalars(
        select(DataRequest)
        .where(DataRequest.user_id == user.id)
        .order_by(DataRequest.created_at.desc())
        .limit(10)
    )
    return [DataRequestOut.model_validate(row) for row in rows]


@router.post("/me/data-export")
async def request_data_export(db: Db, user: CurrentUser, ip: ClientIp) -> DataRequestOut:
    if user.role is not Role.OWNER:
        raise forbidden()
    return DataRequestOut.model_validate(await _ask(db, user, DataRequestKind.EXPORT, ip))


@router.post("/me/deletion-request")
async def request_data_deletion(
    body: PasswordIn, db: Db, user: CurrentUser, ip: ClientIp
) -> DataRequestOut:
    """Nothing is deleted yet: the pet stays guarded until its collar is returned."""
    if user.role is not Role.OWNER:
        raise forbidden()
    await auth.confirm_password(db, user, body.password, ip=ip)
    return DataRequestOut.model_validate(await _ask(db, user, DataRequestKind.DELETION, ip))


# --- the admin -------------------------------------------------------------


async def _get(db: Db, request_id: uuid.UUID, *, lock: bool = False) -> DataRequest:
    query = select(DataRequest).where(DataRequest.id == request_id)
    row = await db.scalar(query.with_for_update(of=DataRequest) if lock else query)
    if row is None:
        raise not_found()
    return row


async def _open_one(db: Db, request_id: uuid.UUID) -> tuple[DataRequest, User]:
    row = await _get(db, request_id, lock=True)
    if row.status is not DataRequestStatus.OPEN or row.user is None:
        raise ApiError(409, "request_closed", "Somebody has already closed this request")
    return row, row.user


async def _details(db: Db, row: DataRequest) -> DataRequestDetailsOut:
    owner_id, pets, worn = None, [], []
    if row.user_id:
        owner_id = await db.scalar(select(Owner.id).where(Owner.user_id == row.user_id))
        mine = select(Pet).where(Pet.owner_id == owner_id).order_by(Pet.name)
        pets = list(await db.scalars(mine))
        active = select(DeviceAssignment.pet_id).where(DeviceAssignment.returned_at.is_(None))
        with_device = set(
            await db.scalars(active.where(DeviceAssignment.pet_id.in_([pet.id for pet in pets])))
        )
        worn = [pet.name for pet in pets if pet.id in with_device]
    return DataRequestDetailsOut.model_validate(
        {
            **DataRequestOut.model_validate(row).model_dump(),
            "user": row.user,
            "owner_id": owner_id,
            "closed_by": row.closed_by,
            "pets": [pet.name for pet in pets],
            "position_count": (
                await personal_data.count_positions(db, row.user_id) if row.user_id else 0
            ),
            "pets_with_device": worn,
        }
    )


@router.get("/data-requests")
async def list_data_requests(
    db: Db, _: Admin, page: PagingDep, closed: bool = False
) -> Page[DataRequestDetailsOut]:
    """The open ones from the oldest, because each has a deadline."""
    is_open = DataRequest.status == DataRequestStatus.OPEN
    condition = ~is_open if closed else is_open
    total = await db.scalar(select(func.count()).select_from(DataRequest).where(condition)) or 0
    order = DataRequest.closed_at.desc() if closed else DataRequest.created_at
    rows = await db.scalars(
        select(DataRequest)
        .where(condition)
        .order_by(order, DataRequest.id)
        .limit(page.limit)
        .offset(page.offset)
    )
    return Page(items=[await _details(db, row) for row in rows], total=total)


@router.get("/data-requests/{request_id}/export", response_class=StreamingResponse)
async def download_data_export(
    request_id: uuid.UUID, db: Db, admin: Admin, ip: ClientIp
) -> StreamingResponse:
    row = await _get(db, request_id)
    if row.user is None:
        raise ApiError(409, "already_erased", "The data has already been deleted")
    file = await personal_data.export(db, row.user)
    details = {"user_id": str(row.user.id)}
    audit.record(db, "data.exported", actor_id=admin.id, ip=ip, details=details)
    await db.commit()
    name = f"podaci-{local_today().isoformat()}.zip"
    headers = {"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"}
    done = BackgroundTask(file.close)
    return StreamingResponse(file, media_type="application/zip", headers=headers, background=done)


@router.post("/data-requests/{request_id}/close")
async def close_data_request(
    request_id: uuid.UUID, body: DataRequestCloseIn, db: Db, admin: Admin, ip: ClientIp
) -> DataRequestDetailsOut:
    """The copy was sent, or the owner gave up. A deletion is done only by `erase`."""
    row, user = await _open_one(db, request_id)
    status = DataRequestStatus(body.status)
    if row.kind is DataRequestKind.DELETION and status is DataRequestStatus.DONE:
        raise ApiError(409, "use_erase", "Delete the data instead")
    row.status, row.closed_at, row.closed_by = status, utcnow(), admin
    details = {"user_id": str(user.id), "kind": row.kind.value, "status": status.value}
    audit.record(db, "data.request_closed", actor_id=admin.id, ip=ip, details=details)
    await db.commit()
    return await _details(db, row)


@router.post("/data-requests/{request_id}/erase", status_code=204)
async def erase_personal_data(request_id: uuid.UUID, db: Db, admin: Admin, ip: ClientIp) -> None:
    """Deletes the owner, the pets and all that is known about them. Cannot be undone."""
    row, user = await _open_one(db, request_id)
    if row.kind is not DataRequestKind.DELETION:
        raise ApiError(409, "not_a_deletion", "The owner did not ask for a deletion")
    others = select(DataRequest).where(
        DataRequest.user_id == user.id, DataRequest.status == DataRequestStatus.OPEN
    )
    for request in await db.scalars(others.with_for_update(of=DataRequest)):
        request.status = DataRequestStatus.DONE
        request.closed_at, request.closed_by = utcnow(), admin
    details = {"request_id": str(row.id)}
    audit.record(db, "data.erased", actor_id=admin.id, ip=ip, details=details)
    await db.flush()
    keys = await personal_data.erase(db, user.id)
    await db.commit()
    for key in keys:
        await photos.remove(key)
