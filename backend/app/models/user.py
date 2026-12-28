import enum
from datetime import datetime

from sqlalchemy import CheckConstraint, Enum, Index, String, func, true
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Role(enum.StrEnum):
    ADMIN = "ADMIN"
    OPERATOR = "OPERATOR"
    OWNER = "OWNER"


class User(Base):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(String(254))
    first_name: Mapped[str] = mapped_column(String(100))
    last_name: Mapped[str] = mapped_column(String(100))
    # E.164. Escalation calls admins and operators, so they must have one.
    phone: Mapped[str | None] = mapped_column(String(16))
    # Empty until an invited user sets a password.
    password_hash: Mapped[str | None] = mapped_column(String(255))
    role: Mapped[Role] = mapped_column(
        Enum(Role, native_enum=False, create_constraint=True, length=16, name="role")
    )
    is_active: Mapped[bool] = mapped_column(default=True, server_default=true())
    last_login_at: Mapped[datetime | None]
    # Stands in for the permission on the phone until the real push exists (see docs/ODLUKE.md).
    push_enabled: Mapped[bool] = mapped_column(default=True, server_default=true())
    last_test_alarm_at: Mapped[datetime | None]

    __table_args__ = (
        Index("uq_users_email_lower", func.lower(email), unique=True),
        CheckConstraint("role = 'OWNER' OR phone IS NOT NULL", name="staff_phone"),
        CheckConstraint(r"phone ~ '^\+[1-9][0-9]{6,14}$'", name="phone_e164"),
    )
