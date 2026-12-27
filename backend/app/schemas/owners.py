import uuid
from datetime import datetime

from app.schemas.common import (
    Email,
    In,
    Line,
    OptionalLine,
    OptionalNote,
    OptionalPhone,
    OptionalShortText,
    Out,
    Phone,
    ShortText,
    patch_of,
)
from app.schemas.users import InvitationStatus


class OwnerIn(In):
    email: Email
    first_name: ShortText
    last_name: ShortText
    phone: Phone
    address: Line
    city: ShortText
    postal_code: OptionalShortText = None
    backup_contact_name: OptionalLine = None
    backup_contact_phone: OptionalPhone = None
    notes: OptionalNote = None


OwnerPatch = patch_of(OwnerIn, "OwnerPatch")


class OwnerOut(Out):
    id: uuid.UUID
    user_id: uuid.UUID
    email: str
    first_name: str
    last_name: str
    phone: str
    address: str
    city: str
    postal_code: str | None
    backup_contact_name: str | None
    backup_contact_phone: str | None
    phone_verified_at: datetime | None
    is_active: bool
    invitation_status: InvitationStatus
    # Always null for the owner: these are the staff's notes.
    notes: str | None
