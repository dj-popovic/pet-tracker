import uuid
from datetime import date

from app.models import Point, VetServiceType
from app.schemas.common import (
    Date,
    In,
    Line,
    OptionalEmail,
    OptionalLine,
    OptionalNote,
    OptionalPhone,
    OptionalShortText,
    Out,
    patch_of,
)


class ClinicIn(In):
    name: Line
    address: OptionalLine = None
    city: OptionalShortText = None
    phone: OptionalPhone = None
    emergency_phone: OptionalPhone = None
    email: OptionalEmail = None
    location: Point | None = None


ClinicPatch = patch_of(ClinicIn, "ClinicPatch")


class ClinicOut(Out):
    id: uuid.UUID
    name: str
    address: str | None
    city: str | None
    phone: str | None
    emergency_phone: str | None
    email: str | None
    location: Point | None


class VetServiceIn(In):
    type: VetServiceType
    vet_clinic_id: uuid.UUID | None = None
    performed_at: Date
    next_due_at: Date | None = None
    description: OptionalNote = None


VetServicePatch = patch_of(VetServiceIn, "VetServicePatch")


class VetServiceOut(Out):
    id: uuid.UUID
    type: VetServiceType
    clinic: ClinicOut | None
    performed_at: date
    next_due_at: date | None
    description: str | None
