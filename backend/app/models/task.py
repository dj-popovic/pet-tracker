import enum
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, Enum, ForeignKey, Index, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.pet import Pet
from app.models.user import User


class TaskType(enum.StrEnum):
    # The pet moved: its perimeter stays as it is until an operator checks it.
    CHECK_PERIMETER = "CHECK_PERIMETER"
    LOW_BATTERY = "LOW_BATTERY"


class OperatorTask(Base):
    __tablename__ = "operator_tasks"

    type: Mapped[TaskType] = mapped_column(
        Enum(TaskType, native_enum=False, create_constraint=True, length=32, name="type")
    )
    pet_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pets.id", ondelete="CASCADE"), index=True)
    details: Mapped[dict[str, Any]] = mapped_column(JSONB)
    completed_at: Mapped[datetime | None]
    completed_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))

    pet: Mapped[Pet] = relationship(lazy="joined", innerjoin=True)
    completed_by: Mapped[User | None] = relationship(lazy="joined")

    __table_args__ = (
        CheckConstraint(
            "(completed_at IS NULL) = (completed_by_id IS NULL)", name="completed_complete"
        ),
        Index(
            "uq_operator_tasks_open",
            "pet_id",
            "type",
            unique=True,
            postgresql_where=text("completed_at IS NULL"),
        ),
    )
