import enum
from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, Enum, Index, String, func, true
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
    # The second step of a staff login, encrypted. In use only once `totp_enabled_at` is set.
    totp_secret: Mapped[str | None] = mapped_column(String(255))
    totp_enabled_at: Mapped[datetime | None]
    # Of the last accepted code, which must not work twice.
    totp_last_step: Mapped[int | None] = mapped_column(BigInteger)

    __table_args__ = (
        Index("uq_users_email_lower", func.lower(email), unique=True),
        CheckConstraint("role = 'OWNER' OR phone IS NOT NULL", name="staff_phone"),
        CheckConstraint("totp_enabled_at IS NULL OR totp_secret IS NOT NULL", name="totp_complete"),
        CheckConstraint(r"phone ~ '^\+[1-9][0-9]{6,14}$'", name="phone_e164"),
    )

    @property
    def totp_enabled(self) -> bool:
        return self.totp_enabled_at is not None
