"""Who may do what: the table from chapter 1 of the specification."""

import enum
import uuid

from app.errors import forbidden, not_found
from app.models import Role


class Permission(enum.StrEnum):
    LIVE_LOCATION_VIEW = "live_location.view"
    HISTORY_VIEW = "history.view"
    PERIMETER_VIEW = "perimeter.view"
    PERIMETER_EDIT = "perimeter.edit"
    PERIMETER_PAUSE = "perimeter.pause"
    # Also covers viewing a pet's data and the owner's contact details.
    PET_EDIT = "pet.edit"
    # New owners and pets, invitations to owners, vet clinics, operator tasks.
    RECORDS_MANAGE = "records.manage"
    LOST_REPORT = "lost_report"
    ALARM_HANDLE = "alarm.handle"
    EQUIPMENT_VIEW = "equipment.view"
    EQUIPMENT_MANAGE = "equipment.manage"
    SHIFT_VIEW = "shift.view"
    SHIFT_MANAGE = "shift.manage"
    USER_MANAGE = "user.manage"
    SETTINGS_MANAGE = "settings.manage"
    AUDIT_VIEW = "audit.view"


class Scope(enum.Enum):
    NONE = 0
    OWN = 1
    ALL = 2


_P = Permission

_OPERATOR = {
    _P.LIVE_LOCATION_VIEW: Scope.ALL,
    _P.HISTORY_VIEW: Scope.ALL,
    _P.PERIMETER_VIEW: Scope.ALL,
    _P.PERIMETER_EDIT: Scope.ALL,
    _P.PERIMETER_PAUSE: Scope.ALL,
    _P.PET_EDIT: Scope.ALL,
    _P.RECORDS_MANAGE: Scope.ALL,
    _P.LOST_REPORT: Scope.ALL,
    _P.ALARM_HANDLE: Scope.ALL,
    _P.EQUIPMENT_VIEW: Scope.ALL,
    _P.SHIFT_VIEW: Scope.OWN,
}

_OWNER = {
    _P.LIVE_LOCATION_VIEW: Scope.OWN,
    _P.HISTORY_VIEW: Scope.OWN,
    _P.PERIMETER_VIEW: Scope.OWN,
    _P.PERIMETER_PAUSE: Scope.OWN,
    _P.PET_EDIT: Scope.OWN,
    _P.LOST_REPORT: Scope.OWN,
    _P.ALARM_HANDLE: Scope.OWN,
    _P.EQUIPMENT_VIEW: Scope.OWN,
}


def scope_for(role: Role, permission: Permission) -> Scope:
    if role is Role.ADMIN:
        return Scope.ALL
    table = _OPERATOR if role is Role.OPERATOR else _OWNER
    return table.get(permission, Scope.NONE)


def ensure_access(
    role: Role, user_id: uuid.UUID, permission: Permission, *, resource_owner_id: uuid.UUID
) -> None:
    """Check one existing resource. `resource_owner_id` is the user it belongs to."""
    # First, so that an owner cannot learn that somebody else's resource exists.
    if role is Role.OWNER and resource_owner_id != user_id:
        raise not_found()
    scope = scope_for(role, permission)
    if scope is Scope.NONE:
        raise forbidden()
    if scope is Scope.OWN and resource_owner_id != user_id:
        raise not_found()
