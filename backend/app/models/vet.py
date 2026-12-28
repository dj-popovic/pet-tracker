import enum
import uuid
from datetime import date

from sqlalchemy import CheckConstraint, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.types import GeographyPoint, Point, str_enum


class VetClinic(Base):
    __tablename__ = "vet_clinics"

    name: Mapped[str] = mapped_column(String(200))
    address: Mapped[str | None] = mapped_column(String(200))
    city: Mapped[str | None] = mapped_column(String(100))
    phone: Mapped[str | None] = mapped_column(String(16))
    emergency_phone: Mapped[str | None] = mapped_column(String(16))
    email: Mapped[str | None] = mapped_column(String(254))
    location: Mapped[Point | None] = mapped_column(GeographyPoint)


class VetServiceType(enum.StrEnum):
    VACCINATION = "VACCINATION"
    CHECKUP = "CHECKUP"
    DEWORMING = "DEWORMING"
    FLEA_TICK = "FLEA_TICK"
    SURGERY = "SURGERY"
    GROOMING = "GROOMING"
    OTHER = "OTHER"


class VetService(Base):
    __tablename__ = "vet_services"

    pet_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pets.id", ondelete="CASCADE"), index=True)
    # No ON DELETE: a clinic that is in use cannot be deleted.
    vet_clinic_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("vet_clinics.id"), index=True
    )
    type: Mapped[VetServiceType] = mapped_column(str_enum(VetServiceType, "type"))
    performed_at: Mapped[date]
    next_due_at: Mapped[date | None]
    description: Mapped[str | None] = mapped_column(Text)

    clinic: Mapped[VetClinic | None] = relationship(lazy="joined")

    __table_args__ = (CheckConstraint("next_due_at > performed_at", name="next_due_after"),)
