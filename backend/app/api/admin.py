"""The admin's pages: settings, the state of the system and the audit log."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from pydantic import AwareDatetime
from sqlalchemy import Select, func, select

from app.api.deps import ClientIp, require
from app.clock import utcnow
from app.db import Db
from app.models import AuditLog, Collar, Device, Owner, Pet, User, VetClinic
from app.schemas.admin import (
    AppConfigOut,
    AuditOut,
    PersonOut,
    SettingOut,
    StatusOut,
    SubjectOut,
)
from app.schemas.common import Page, PagingDep, Search
from app.services import admin_settings, audit, watchdog
from app.services.admin_settings import SettingName
from app.services.permissions import Permission
from app.services.records import matches
from app.services.settings import AppRules, load_settings
from app.services.traccar import TraccarDep, TraccarError

router = APIRouter(prefix="/api", tags=["admin"])

SettingsAdmin = Annotated[User, Depends(require(Permission.SETTINGS_MANAGE))]
AuditReader = Annotated[User, Depends(require(Permission.AUDIT_VIEW))]


@router.get("/app-config")
async def get_app_config(db: Db) -> AppConfigOut:
    """Public: the mobile app asks before anybody is logged in."""
    rules = await load_settings(db, "app.", AppRules)
    return AppConfigOut(min_version=rules.min_version)


@router.get("/settings")
async def list_settings(db: Db, _: SettingsAdmin) -> list[SettingOut]:
    return [SettingOut.model_validate(row) for row in await admin_settings.current(db)]


@router.patch("/settings")
async def update_settings(
    body: dict[SettingName, int | float | str | None], db: Db, admin: SettingsAdmin, ip: ClientIp
) -> list[SettingOut]:
    """Takes effect at once, also for alarms that are already open where that makes sense."""
    changes = await admin_settings.change(db, body, admin.id)
    if changes:
        details = {"changes": changes}
        audit.record(db, "settings.updated", actor_id=admin.id, ip=ip, details=details)
        await db.commit()
    return await list_settings(db, admin)


@router.get("/system")
async def get_system_status(db: Db, _: SettingsAdmin, traccar: TraccarDep) -> StatusOut:
    now = utcnow()
    beats = await watchdog.last_beats(db)
    worker, backup = beats.get(watchdog.WORKER), beats.get(watchdog.BACKUP)
    try:
        await traccar.ping()
        traccar_ok = True
    except TraccarError:
        traccar_ok = False
    return StatusOut(
        server_time=now,
        worker_at=worker,
        worker_ok=worker is not None and now - worker < watchdog.WORKER_TIMEOUT,
        traccar_ok=traccar_ok,
        backup_at=backup,
        backup_ok=backup is not None and now - backup < watchdog.BACKUP_TIMEOUT,
        clean_up_at=beats.get(watchdog.CLEAN_UP),
    )


# --- audit log -------------------------------------------------------------


_KINDS = ("pet", "owner", "user", "device", "collar", "clinic")


def _ids(rows: list[AuditLog], kind: str) -> set[uuid.UUID]:
    values = ((row.details or {}).get(f"{kind}_id") for row in rows)
    return {uuid.UUID(value) for value in values if value}


async def _subjects(db: Db, rows: list[AuditLog]) -> dict[uuid.UUID, SubjectOut]:
    """By id. What was deleted has no name any more, and is left out."""
    full_name = func.concat(User.first_name, " ", User.last_name)
    names: dict[str, Select[uuid.UUID, str]] = {
        "pet": select(Pet.id, Pet.name),
        "owner": select(Owner.id, full_name).join(User, User.id == Owner.user_id),
        "user": select(User.id, full_name),
        "device": select(Device.id, Device.imei),
        "collar": select(Collar.id, Collar.inventory_code),
        "clinic": select(VetClinic.id, VetClinic.name),
    }
    found: dict[uuid.UUID, SubjectOut] = {}
    for kind in _KINDS:
        if ids := _ids(rows, kind):
            query = names[kind]
            for id_, name in await db.execute(query.where(query.selected_columns[0].in_(ids))):
                found[id_] = SubjectOut.model_validate({"kind": kind, "id": id_, "name": name})
    return found


def _split(row: AuditLog) -> tuple[list[uuid.UUID], dict[str, Any]]:
    details = dict(row.details or {})
    ids = [details.pop(f"{kind}_id", None) for kind in _KINDS]
    return [uuid.UUID(value) for value in ids if value], details


@router.get("/audit-log")
async def list_audit_log(
    db: Db,
    _: AuditReader,
    page: PagingDep,
    group: Annotated[list[str], Query(max_length=20)] = [],  # noqa: B006
    q: Search = None,
    pet_id: uuid.UUID | None = None,
    since: AwareDatetime | None = None,
    until: AwareDatetime | None = None,
) -> Page[AuditOut]:
    """Newest first. `group` is the part of the action before the dot, `q` the person who did it."""
    query = select(AuditLog)
    if group:
        query = query.where(func.split_part(AuditLog.action, ".", 1).in_(group))
    if q:
        who = select(User.id).where(matches(q, User.first_name, User.last_name, User.email))
        query = query.where(AuditLog.actor_id.in_(who))
    if pet_id:
        query = query.where(AuditLog.details["pet_id"].astext == str(pet_id))
    if since:
        query = query.where(AuditLog.created_at >= since)
    if until:
        query = query.where(AuditLog.created_at < until)
    total = await db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = list(
        await db.scalars(
            query.order_by(AuditLog.created_at.desc(), AuditLog.id)
            .limit(page.limit)
            .offset(page.offset)
        )
    )
    actor_ids = {row.actor_id for row in rows if row.actor_id}
    actors = {
        user.id: PersonOut.model_validate(user)
        for user in await db.scalars(select(User).where(User.id.in_(actor_ids)))
    }
    subjects = await _subjects(db, rows)
    items = []
    for row in rows:
        ids, details = _split(row)
        items.append(
            AuditOut(
                id=row.id,
                at=row.created_at,
                action=audit.AuditAction(row.action),
                actor=actors.get(row.actor_id) if row.actor_id else None,
                ip=row.ip,
                subjects=[subjects[id_] for id_ in ids if id_ in subjects],
                details=details,
            )
        )
    return Page(items=items, total=total)
