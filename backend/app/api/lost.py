"""Reporting a lost or stolen pet, and the document for the police. See services/lost.py."""

import asyncio
import uuid

from fastapi import APIRouter, Response
from sqlalchemy import select

from app.api.deps import ClientIp, CurrentUser
from app.db import Db
from app.errors import forbidden, not_found
from app.models import LostReport, Position
from app.schemas.lost import LostReportClose, LostReportIn, LostReportOut
from app.services import audit, lost, lost_pdf
from app.services.live import notify, position_out
from app.services.permissions import Permission, Scope, scope_for
from app.services.records import get_pet

router = APIRouter(prefix="/api/pets/{pet_id}/lost-report", tags=["lost"])


def _out(row: LostReport) -> LostReportOut:
    by = row.reported_by
    return LostReportOut(
        id=row.id,
        pet_id=row.pet_id,
        kind=row.kind,
        reported_by=f"{by.first_name} {by.last_name}",
        reported_at=row.reported_at,
        last_seen_at=row.last_seen_at,
        last_seen_note=row.last_seen_note,
        closed_at=row.closed_at,
    )


@router.get("")
async def get_lost_report(pet_id: uuid.UUID, db: Db, user: CurrentUser) -> LostReportOut | None:
    """Empty when the pet is not lost."""
    pet = await get_pet(db, pet_id, user, Permission.LOST_REPORT)
    row = await lost.current(db, pet.id)
    return _out(row) if row else None


@router.post("")
async def report_lost(
    pet_id: uuid.UUID, body: LostReportIn, db: Db, user: CurrentUser, ip: ClientIp
) -> LostReportOut:
    """Idempotent: a report that is already open stays as it is."""
    pet = await get_pet(db, pet_id, user, Permission.LOST_REPORT, lock=True)
    row, is_new = await lost.report(db, pet, user, **body.model_dump())
    if is_new:
        details = {"pet_id": str(pet.id), "kind": row.kind.value}
        audit.record(db, "lost.reported", actor_id=user.id, ip=ip, details=details)
        await notify(db, pet.id)
    result = _out(row)
    await db.commit()
    return result


@router.post("/close")
async def close_lost_report(
    pet_id: uuid.UUID, body: LostReportClose, db: Db, user: CurrentUser, ip: ClientIp
) -> LostReportOut:
    pet = await get_pet(db, pet_id, user, Permission.LOST_REPORT, lock=True)
    row = await lost.close(db, pet, user, body.resolution, body.note)
    details = {"pet_id": str(pet.id), "resolution": body.resolution.value}
    audit.record(db, "lost.closed", actor_id=user.id, ip=ip, details=details)
    await notify(db, pet.id)
    result = _out(row)
    await db.commit()
    return result


@router.get("/pdf", response_class=Response, responses={200: {"content": {"application/pdf": {}}}})
async def export_lost_report(
    pet_id: uuid.UUID, db: Db, user: CurrentUser, ip: ClientIp
) -> Response:
    """For the police or a vet. Only staff: it holds personal data and the pet's movement."""
    pet = await get_pet(db, pet_id, user, Permission.LOST_REPORT)
    if scope_for(user.role, Permission.LOST_REPORT) is not Scope.ALL:
        raise forbidden()
    row = await lost.current(db, pet.id)
    if row is None:
        raise not_found()
    since, until = lost.period(row)
    rows = await db.scalars(
        select(Position)
        .where(Position.pet_id == pet.id, Position.fix_time >= since, Position.fix_time <= until)
        .order_by(Position.fix_time)
    )
    way = lost.stops([position_out(position) for position in rows], limit=lost_pdf.MAX_ROWS)
    document = lost_pdf.collect(pet, row, way, since, until)
    details = {"pet_id": str(pet.id), "from": since.isoformat(), "to": until.isoformat()}
    audit.record(db, "lost.exported", actor_id=user.id, ip=ip, details=details)
    await db.commit()
    content = await asyncio.to_thread(lost_pdf.render, document)
    headers = {
        "Content-Disposition": 'attachment; filename="izvestaj.pdf"',
        "Cache-Control": "no-store",
    }
    return Response(content, media_type="application/pdf", headers=headers)
