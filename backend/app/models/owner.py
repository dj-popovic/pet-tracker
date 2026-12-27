import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.user import User

E164 = r"'^\+[1-9][0-9]{6,14}$'"


class Owner(Base):
    """The name, email and phone are in `users`."""

    __tablename__ = "owners"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), unique=True
    )
    address: Mapped[str] = mapped_column(String(200))
    city: Mapped[str] = mapped_column(String(100))
    postal_code: Mapped[str | None] = mapped_column(String(10))
    # Has no account. Called when the owner does not answer an alarm.
    backup_contact_name: Mapped[str | None] = mapped_column(String(200))
    backup_contact_phone: Mapped[str | None] = mapped_column(String(16))
    phone_verified_at: Mapped[datetime | None]
    # For staff only. The API never shows it to the owner.
    notes: Mapped[str | None] = mapped_column(Text)

    user: Mapped[User] = relationship(lazy="joined", innerjoin=True)

    __table_args__ = (
        CheckConstraint(f"backup_contact_phone ~ {E164}", name="backup_phone_e164"),
        CheckConstraint(
            "(backup_contact_name IS NULL) = (backup_contact_phone IS NULL)",
            name="backup_contact_complete",
        ),
    )
