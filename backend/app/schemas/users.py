import enum
import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field

from app.models import Role
from app.schemas.common import Email, In, Out, Phone, ShortText, patch_of


class InvitationStatus(enum.StrEnum):
    NOT_INVITED = "NOT_INVITED"
    INVITED = "INVITED"
    EXPIRED = "EXPIRED"
    ACCEPTED = "ACCEPTED"


class UserOut(Out):
    id: uuid.UUID
    email: str
    first_name: str
    last_name: str
    phone: str | None
    role: Role
    is_active: bool


class MeOut(UserOut):
    totp_enabled: bool
    # Until then the server refuses everything else.
    totp_setup_required: bool


class UserDetailsOut(UserOut):
    invitation_status: InvitationStatus
    totp_enabled: bool
    last_login_at: datetime | None


class StaffIn(In):
    email: Email
    first_name: ShortText
    last_name: ShortText
    phone: Phone
    role: Literal[Role.ADMIN, Role.OPERATOR]


class StaffFields(StaffIn):
    is_active: bool


UserPatch = patch_of(StaffFields, "UserPatch")


class InvitationIn(In):
    user_id: uuid.UUID


class InvitationOut(Out):
    expires_at: datetime


class AcceptInvitationIn(In):
    email: Email
    code: Annotated[str, Field(min_length=8, max_length=20)]
    password: Annotated[str, Field(min_length=10, max_length=128)]
    accept_terms: Literal[True]
