import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel

from app.models import DataRequestKind, DataRequestStatus, Role
from app.schemas.common import In, Out
from app.schemas.users import UserOut
from app.services.admin_settings import SettingName
from app.services.audit import AuditAction


class SettingOut(Out):
    name: SettingName
    value: int | float | str
    default: int | float | str
    minimum: float | None
    maximum: float | None


class StatusOut(BaseModel):
    """When each part last gave a sign of life. Empty: it never did."""

    server_time: datetime
    worker_at: datetime | None
    worker_ok: bool
    traccar_ok: bool
    backup_at: datetime | None
    # Without backups, as on a computer for development, this is false as well.
    backup_ok: bool
    clean_up_at: datetime | None


class PersonOut(Out):
    id: uuid.UUID
    first_name: str
    last_name: str
    role: Role


class SubjectOut(BaseModel):
    """What an entry is about, with the name that it has now."""

    kind: Literal["pet", "owner", "user", "device", "collar", "clinic"]
    id: uuid.UUID
    name: str


class AuditOut(Out):
    id: uuid.UUID
    at: datetime
    action: AuditAction
    # Empty: the system, somebody unknown, or a person whose data was deleted.
    actor: PersonOut | None
    ip: str | None
    subjects: list[SubjectOut]
    details: dict[str, Any]


class DataRequestOut(Out):
    id: uuid.UUID
    kind: DataRequestKind
    status: DataRequestStatus
    created_at: datetime
    closed_at: datetime | None


class DataRequestDetailsOut(DataRequestOut):
    # Empty after the data was deleted.
    user: UserOut | None
    owner_id: uuid.UUID | None
    closed_by: UserOut | None
    # What would be deleted.
    pets: list[str]
    position_count: int
    # Their collar must come back before the data can be deleted.
    pets_with_device: list[str]


class DataRequestCloseIn(In):
    status: Literal["DONE", "CANCELLED"]


class AppConfigOut(BaseModel):
    min_version: str
