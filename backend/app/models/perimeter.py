import enum
import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, text, true
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.types import GeographyPoint, GeographyPolygon, Point, str_enum


class PerimeterShape(enum.StrEnum):
    CIRCLE = "CIRCLE"
    POLYGON = "POLYGON"


class PerimeterMode(enum.StrEnum):
    ARMED = "ARMED"
    PAUSED = "PAUSED"


class PauseReason(enum.StrEnum):
    WALK = "WALK"
    TRANSPORT = "TRANSPORT"
    VET = "VET"
    OTHER = "OTHER"


class PetPositionState(enum.StrEnum):
    INSIDE = "INSIDE"
    # One position outside. Nobody is told until it is confirmed.
    SUSPECT = "SUSPECT"
    OUTSIDE = "OUTSIDE"
    UNKNOWN = "UNKNOWN"


class StateReason(enum.StrEnum):
    POSITION = "POSITION"
    # No confirmation of a suspected escape came in time.
    TIME_LIMIT = "TIME_LIMIT"
    FALSE_ALARM = "FALSE_ALARM"
    COLLAR_CHANGED = "COLLAR_CHANGED"
    PAUSED = "PAUSED"
    RESUMED = "RESUMED"
    # The pause was over and the pet was at home, so the perimeter came back on its own.
    PET_HOME = "PET_HOME"
    PET_LOST = "PET_LOST"
    PET_FOUND = "PET_FOUND"


class Perimeter(Base):
    """Never changed: an edit adds a new version."""

    __tablename__ = "perimeters"

    pet_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pets.id"))
    name: Mapped[str] = mapped_column(String(100))
    shape: Mapped[PerimeterShape] = mapped_column(str_enum(PerimeterShape, "shape"))
    # Also for a circle, so that every distance is measured in the same way.
    geom: Mapped[list[Point]] = mapped_column(GeographyPolygon)
    center: Mapped[Point | None] = mapped_column(GeographyPoint)
    radius_m: Mapped[float | None]
    buffer_m: Mapped[float]
    is_current: Mapped[bool] = mapped_column(default=True, server_default=true())
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))

    __table_args__ = (
        CheckConstraint(
            "(shape = 'CIRCLE') = (center IS NOT NULL AND radius_m IS NOT NULL)", name="circle_data"
        ),
        Index("ix_perimeters_pet_id", "pet_id"),
        Index("uq_perimeters_current", "pet_id", unique=True, postgresql_where=text("is_current")),
    )


class PerimeterState(Base):
    """One row per pet that has a perimeter. Locked while a position is being looked at."""

    __tablename__ = "perimeter_states"

    pet_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pets.id"), unique=True)
    state: Mapped[PerimeterMode] = mapped_column(
        str_enum(PerimeterMode, "state"), default=PerimeterMode.ARMED, server_default="ARMED"
    )
    pause_reason: Mapped[PauseReason | None] = mapped_column(str_enum(PauseReason, "pause_reason"))
    paused_at: Mapped[datetime | None]
    planned_resume_at: Mapped[datetime | None]
    # When the owner was asked whether they are back. Empty again after an answer.
    reminded_at: Mapped[datetime | None]
    changed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    pet_position_state: Mapped[PetPositionState] = mapped_column(
        str_enum(PetPositionState, "pet_position_state"),
        default=PetPositionState.UNKNOWN,
        server_default="UNKNOWN",
    )
    outside_votes: Mapped[int] = mapped_column(default=0, server_default="0")
    inside_votes: Mapped[int] = mapped_column(default=0, server_default="0")
    # By our clock, not by the time of the position.
    suspect_since: Mapped[datetime | None]
    last_evaluated_fix_at: Mapped[datetime | None]

    __table_args__ = (
        CheckConstraint(
            "(state = 'PAUSED') = (pause_reason IS NOT NULL AND paused_at IS NOT NULL"
            " AND planned_resume_at IS NOT NULL)",
            name="pause_complete",
        ),
    )


class PerimeterStateLog(Base):
    """Rows are only ever added."""

    __tablename__ = "perimeter_state_log"

    pet_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pets.id"))
    at: Mapped[datetime]
    # Empty when the system did it.
    changed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    from_state: Mapped[PerimeterMode] = mapped_column(str_enum(PerimeterMode, "from_state"))
    to_state: Mapped[PerimeterMode] = mapped_column(str_enum(PerimeterMode, "to_state"))
    from_position_state: Mapped[PetPositionState] = mapped_column(
        str_enum(PetPositionState, "from_position_state")
    )
    to_position_state: Mapped[PetPositionState] = mapped_column(
        str_enum(PetPositionState, "to_position_state")
    )
    reason: Mapped[StateReason] = mapped_column(str_enum(StateReason, "reason"))

    __table_args__ = (Index("ix_perimeter_state_log_pet_id_at", "pet_id", text("at DESC")),)
