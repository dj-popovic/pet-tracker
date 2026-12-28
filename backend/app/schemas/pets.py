import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.models import PetStatus, PhotoKind, Point, ResidenceType, Sex, Species, TaskType
from app.schemas.common import (
    BlankToNone,
    Date,
    In,
    Line,
    OptionalNote,
    OptionalShortText,
    Out,
    ShortText,
    patch_of,
)
from app.schemas.users import UserOut
from app.schemas.vets import ClinicOut

Microchip = Annotated[
    Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[0-9]{15}$")] | None,
    BlankToNone,
]


class PetIn(In):
    name: ShortText
    species: Species
    breed: OptionalShortText = None
    sex: Sex | None = None
    birth_date: Date | None = None
    # When the date is unknown. The server turns it into an approximate `birth_date`.
    approximate_age_months: Annotated[int, Field(ge=0, le=600)] | None = None
    is_neutered: bool | None = None

    weight_kg: Annotated[float, Field(gt=0, le=200)]
    neck_cm: Annotated[float, Field(gt=0, le=150)] | None = None
    color: ShortText
    distinctive_marks: OptionalNote = None

    is_microchipped: bool
    microchip_number: Microchip = None
    microchipped_at: Date | None = None
    passport_number: Annotated[
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=50)] | None, BlankToNone
    ] = None

    residence_address: Line
    residence_location: Point | None = None
    residence_type: ResidenceType | None = None

    allergies: OptionalNote = None
    chronic_conditions: OptionalNote = None
    medications: OptionalNote = None
    rabies_vaccinated_at: Date | None = None
    rabies_valid_until: Date | None = None

    temperament: OptionalNote = None
    is_aggressive: bool | None = None
    approaches_strangers: bool | None = None
    recall_notes: OptionalNote = None

    vet_clinic_id: uuid.UUID | None = None
    notes: OptionalNote = None


class PetCreate(PetIn):
    owner_id: uuid.UUID


class PetFields(PetIn):
    # LOST is set only by a lost report.
    status: Literal[PetStatus.ACTIVE, PetStatus.INACTIVE, PetStatus.LOST, PetStatus.DECEASED]


PetPatch = patch_of(PetFields, "PetPatch")


class PhotoOut(Out):
    id: uuid.UUID
    kind: PhotoKind | None
    is_primary: bool
    # Signed links that work without a login for an hour or two.
    url: str
    thumb_url: str


class PhotoPatch(In):
    kind: PhotoKind | None = None
    is_primary: Literal[True] | None = None


class PetOwnerOut(Out):
    id: uuid.UUID
    first_name: str
    last_name: str
    phone: str
    email: str


class PetListItem(Out):
    id: uuid.UUID
    name: str
    species: Species
    breed: str | None
    status: PetStatus
    microchip_number: str | None
    owner: PetOwnerOut
    photo: PhotoOut | None


class PetOut(Out):
    id: uuid.UUID
    owner: PetOwnerOut
    name: str
    species: Species
    breed: str | None
    sex: Sex | None
    birth_date: date | None
    birth_date_is_approximate: bool
    is_neutered: bool | None
    weight_kg: float
    neck_cm: float | None
    color: str
    distinctive_marks: str | None
    is_microchipped: bool
    microchip_number: str | None
    microchipped_at: date | None
    passport_number: str | None
    residence_address: str
    residence_location: Point | None
    residence_type: ResidenceType | None
    allergies: str | None
    chronic_conditions: str | None
    medications: str | None
    rabies_vaccinated_at: date | None
    rabies_valid_until: date | None
    temperament: str | None
    is_aggressive: bool | None
    approaches_strangers: bool | None
    recall_notes: str | None
    vet_clinic: ClinicOut | None
    status: PetStatus
    notes: str | None
    photos: list[PhotoOut]


class AddressChange(Out):
    # Whose address changed: the pet's residence or the owner's own address.
    source: Literal["PET", "OWNER"]
    old: str
    new: str


class TaskOut(Out):
    id: uuid.UUID
    type: TaskType
    pet_id: uuid.UUID
    pet_name: str
    owner_name: str
    # Only for CHECK_PERIMETER.
    changes: list[AddressChange]
    created_at: datetime
    completed_at: datetime | None
    completed_by: UserOut | None
