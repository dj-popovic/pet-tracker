import enum
import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Index, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.types import str_enum
from app.models.user import User


class LostKind(enum.StrEnum):
    LOST = "LOST"
    STOLEN = "STOLEN"


class LostReport(Base):
    """While it is not closed, the pet's status is LOST and its alarm is open."""

    __tablename__ = "lost_reports"

    pet_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pets.id"), index=True)
    kind: Mapped[LostKind] = mapped_column(str_enum(LostKind, "kind"))
    reported_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    reported_at: Mapped[datetime]
    # By a person. What the collar says is in `positions`.
    last_seen_at: Mapped[datetime | None]
    last_seen_note: Mapped[str | None] = mapped_column(Text)
    closed_at: Mapped[datetime | None]
    closed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))

    reported_by: Mapped[User] = relationship(lazy="joined", foreign_keys=[reported_by_id])

    __table_args__ = (
        Index(
            "uq_lost_reports_open",
            "pet_id",
            unique=True,
            postgresql_where=text("closed_at IS NULL"),
        ),
    )
