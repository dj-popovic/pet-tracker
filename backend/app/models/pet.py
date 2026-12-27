import enum
import uuid
from datetime import date

from sqlalchemy import (
    CheckConstraint,
    Enum,
    ForeignKey,
    Index,
    Numeric,
    String,
    Text,
    false,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.owner import Owner
from app.models.vet import VetClinic


def _enum(cls: type[enum.StrEnum], name: str) -> Enum:
    return Enum(cls, native_enum=False, create_constraint=True, length=16, name=name)


class Species(enum.StrEnum):
    DOG = "DOG"
    CAT = "CAT"
    OTHER = "OTHER"


class Sex(enum.StrEnum):
    MALE = "MALE"
    FEMALE = "FEMALE"


class ResidenceType(enum.StrEnum):
    APARTMENT = "APARTMENT"
    HOUSE_YARD = "HOUSE_YARD"
    FARM = "FARM"
    OTHER = "OTHER"


class PetStatus(enum.StrEnum):
    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
    # Set only by a lost report, which comes in phase 5.
    LOST = "LOST"
    DECEASED = "DECEASED"


class PhotoKind(enum.StrEnum):
    FACE = "FACE"
    FULL_BODY = "FULL_BODY"
    MARKS = "MARKS"


class Pet(Base):
    """`residence_location` comes in phase 3, together with the map it is picked on."""

    __tablename__ = "pets"

    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("owners.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    species: Mapped[Species] = mapped_column(_enum(Species, "species"))
    breed: Mapped[str | None] = mapped_column(String(100))
    sex: Mapped[Sex | None] = mapped_column(_enum(Sex, "sex"))
    birth_date: Mapped[date | None]
    birth_date_is_approximate: Mapped[bool] = mapped_column(default=False, server_default=false())
    is_neutered: Mapped[bool | None]

    weight_kg: Mapped[float] = mapped_column(Numeric(5, 2, asdecimal=False))
    neck_cm: Mapped[float | None] = mapped_column(Numeric(4, 1, asdecimal=False))
    color: Mapped[str] = mapped_column(String(100))
    distinctive_marks: Mapped[str | None] = mapped_column(Text)

    is_microchipped: Mapped[bool]
    microchip_number: Mapped[str | None] = mapped_column(String(15), unique=True)
    microchipped_at: Mapped[date | None]
    passport_number: Mapped[str | None] = mapped_column(String(50))

    residence_address: Mapped[str] = mapped_column(String(200))
    residence_type: Mapped[ResidenceType | None] = mapped_column(
        _enum(ResidenceType, "residence_type")
    )

    allergies: Mapped[str | None] = mapped_column(Text)
    chronic_conditions: Mapped[str | None] = mapped_column(Text)
    medications: Mapped[str | None] = mapped_column(Text)
    rabies_vaccinated_at: Mapped[date | None]
    rabies_valid_until: Mapped[date | None]

    temperament: Mapped[str | None] = mapped_column(Text)
    is_aggressive: Mapped[bool | None]
    approaches_strangers: Mapped[bool | None]
    recall_notes: Mapped[str | None] = mapped_column(Text)

    vet_clinic_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("vet_clinics.id"), index=True
    )
    status: Mapped[PetStatus] = mapped_column(
        _enum(PetStatus, "status"), default=PetStatus.ACTIVE, server_default="ACTIVE"
    )
    notes: Mapped[str | None] = mapped_column(Text)

    owner: Mapped[Owner] = relationship(lazy="joined", innerjoin=True)
    vet_clinic: Mapped[VetClinic | None] = relationship(lazy="joined")
    photos: Mapped[list["PetPhoto"]] = relationship(
        lazy="selectin", order_by="PetPhoto.created_at", passive_deletes=True
    )

    __table_args__ = (
        CheckConstraint("microchip_number ~ '^[0-9]{15}$'", name="microchip_format"),
        CheckConstraint(
            "is_microchipped = (microchip_number IS NOT NULL)", name="microchip_complete"
        ),
        CheckConstraint("weight_kg > 0", name="weight_positive"),
    )


class PetPhoto(Base):
    __tablename__ = "pet_photos"

    pet_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pets.id", ondelete="CASCADE"), index=True)
    storage_key: Mapped[str] = mapped_column(String(64), unique=True)
    is_primary: Mapped[bool] = mapped_column(default=False, server_default=false())
    kind: Mapped[PhotoKind | None] = mapped_column(_enum(PhotoKind, "kind"))

    __table_args__ = (
        Index("uq_pet_photos_primary", "pet_id", unique=True, postgresql_where=text("is_primary")),
    )
