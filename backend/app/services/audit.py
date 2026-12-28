"""Who did what. An admin reads it on the panel's page „Audit log“."""

import enum
import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog


class AuditAction(enum.StrEnum):
    """The part before the dot is the group in the panel's filter."""

    LOGIN = "auth.login"
    LOGIN_FAILED = "auth.login_failed"
    LOGOUT = "auth.logout"
    PASSWORD_REFUSED = "auth.password_refused"  # noqa: S105
    PASSWORD_RESET = "auth.password_reset"  # noqa: S105
    PASSWORD_RESET_REQUESTED = "auth.password_reset_requested"  # noqa: S105
    REFRESH_TOKEN_REUSED = "auth.refresh_token_reused"  # noqa: S105
    TOTP_ENABLED = "auth.totp_enabled"
    TOTP_FAILED = "auth.totp_failed"
    USER_CREATED = "user.created"
    USER_UPDATED = "user.updated"
    USER_TOTP_REMOVED = "user.totp_removed"
    INVITATION_SENT = "invitation.sent"
    INVITATION_ACCEPTED = "invitation.accepted"
    OWNER_CREATED = "owner.created"
    OWNER_UPDATED = "owner.updated"
    PET_CREATED = "pet.created"
    PET_UPDATED = "pet.updated"
    PHOTO_ADDED = "photo.added"
    PHOTO_DELETED = "photo.deleted"
    VET_SERVICE_CREATED = "vet_service.created"
    VET_SERVICE_UPDATED = "vet_service.updated"
    VET_SERVICE_DELETED = "vet_service.deleted"
    CLINIC_CREATED = "clinic.created"
    CLINIC_UPDATED = "clinic.updated"
    CLINIC_DELETED = "clinic.deleted"
    TASK_COMPLETED = "task.completed"
    HISTORY_VIEWED = "history.viewed"
    PERIMETER_CHANGED = "perimeter.changed"
    PERIMETER_PAUSED = "perimeter.paused"
    PERIMETER_PAUSE_CHANGED = "perimeter.pause_changed"
    PERIMETER_RESUMED = "perimeter.resumed"
    ALARM_ACKNOWLEDGED = "alarm.acknowledged"
    ALARM_HELP_NEEDED = "alarm.help_needed"
    ALARM_WITH_OWNER = "alarm.with_owner"
    ALARM_RESOLVED = "alarm.resolved"
    LOST_REPORTED = "lost.reported"
    LOST_CLOSED = "lost.closed"
    LOST_EXPORTED = "lost.exported"
    DEVICE_CREATED = "device.created"
    DEVICE_UPDATED = "device.updated"
    DEVICE_DELETED = "device.deleted"
    DEVICE_ASSIGNED = "device.assigned"
    DEVICE_RETURNED = "device.returned"
    COLLAR_CREATED = "collar.created"
    COLLAR_UPDATED = "collar.updated"
    COLLAR_DELETED = "collar.deleted"
    CONTRACT_CREATED = "contract.created"
    CONTRACT_UPDATED = "contract.updated"
    SHIFT_CREATED = "shift.created"
    SHIFT_UPDATED = "shift.updated"
    SHIFT_DELETED = "shift.deleted"
    SETTINGS_UPDATED = "settings.updated"
    DATA_EXPORT_REQUESTED = "data.export_requested"
    DATA_DELETION_REQUESTED = "data.deletion_requested"
    DATA_EXPORTED = "data.exported"
    DATA_REQUEST_CLOSED = "data.request_closed"
    DATA_ERASED = "data.erased"


def record(
    db: AsyncSession,
    action: str,
    *,
    actor_id: uuid.UUID | None,
    ip: str | None,
    details: dict[str, Any] | None = None,
) -> None:
    """Added to the caller's transaction. Never put passwords, codes or tokens in `details`,
    nor names: a person's data must be deletable, and these rows stay.
    """
    db.add(AuditLog(action=AuditAction(action).value, actor_id=actor_id, ip=ip, details=details))
