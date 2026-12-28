"""What owners ask to be done with their personal data."""

import enum
import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.types import str_enum
from app.models.user import User


class DataRequestKind(enum.StrEnum):
    EXPORT = "EXPORT"
    DELETION = "DELETION"


class DataRequestStatus(enum.StrEnum):
    OPEN = "OPEN"
    DONE = "DONE"
    # The owner changed their mind.
    CANCELLED = "CANCELLED"


class DataRequest(Base):
    __tablename__ = "data_requests"

    # Empty after the data was deleted. The request stays as a proof, without a name.
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    kind: Mapped[DataRequestKind] = mapped_column(str_enum(DataRequestKind, "kind"))
    status: Mapped[DataRequestStatus] = mapped_column(
        str_enum(DataRequestStatus, "status"),
        default=DataRequestStatus.OPEN,
        server_default="OPEN",
    )
    closed_at: Mapped[datetime | None]
    closed_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    user: Mapped[User | None] = relationship(lazy="joined", foreign_keys=[user_id])
    closed_by: Mapped[User | None] = relationship(lazy="joined", foreign_keys=[closed_by_id])

    __table_args__ = (
        CheckConstraint("(status = 'OPEN') = (closed_at IS NULL)", name="closed_complete"),
        Index(
            "uq_data_requests_open",
            "user_id",
            "kind",
            unique=True,
            postgresql_where=text("status = 'OPEN'"),
        ),
    )
