"""Who is told about an alarm, when, and how it went (chapter 7)."""

import enum
import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, UniqueConstraint, false
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.types import str_enum
from app.models.user import User


class DutyLevel(enum.StrEnum):
    PRIMARY = "PRIMARY"
    # Steps in when nobody has the primary shift.
    BACKUP = "BACKUP"


class DutyShift(Base):
    __tablename__ = "duty_shifts"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]
    level: Mapped[DutyLevel] = mapped_column(str_enum(DutyLevel, "level"))

    user: Mapped[User] = relationship(lazy="joined", innerjoin=True)

    __table_args__ = (
        CheckConstraint("ends_at > starts_at", name="period"),
        Index("ix_duty_shifts_ends_at", "ends_at"),
    )


class StepStatus(enum.StrEnum):
    PENDING = "PENDING"
    DONE = "DONE"
    CANCELLED = "CANCELLED"


class EscalationStep(Base):
    """Written ahead, so that a restart neither skips nor repeats a step."""

    __tablename__ = "alarm_escalation_steps"

    alarm_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("alarms.id"))
    # One of `StepKind` in services/escalation.py. The repeated calls have a number at the end.
    step: Mapped[str] = mapped_column(String(32))
    due_at: Mapped[datetime]
    status: Mapped[StepStatus] = mapped_column(
        str_enum(StepStatus, "status"), default=StepStatus.PENDING, server_default="PENDING"
    )
    executed_at: Mapped[datetime | None]

    __table_args__ = (
        UniqueConstraint("alarm_id", "step"),
        Index("ix_alarm_escalation_steps_due", "status", "due_at"),
    )


class Channel(enum.StrEnum):
    PUSH = "PUSH"
    SMS = "SMS"
    CALL = "CALL"


class MessageStatus(enum.StrEnum):
    SENT = "SENT"
    RINGING = "RINGING"
    # The person pressed 1. Only answering proves nothing: it may be a voice mailbox.
    CONFIRMED = "CONFIRMED"
    VOICEMAIL = "VOICEMAIL"
    NO_ANSWER = "NO_ANSWER"


class Notification(Base):
    """A message to one person. For now nothing leaves the system: see services/messages.py."""

    __tablename__ = "notifications"

    channel: Mapped[Channel] = mapped_column(str_enum(Channel, "channel"))
    status: Mapped[MessageStatus] = mapped_column(str_enum(MessageStatus, "status"))
    # Empty for a backup contact, who has no account.
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    recipient: Mapped[str] = mapped_column(String(201))
    phone: Mapped[str | None] = mapped_column(String(16))
    alarm_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("alarms.id"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    # With the sound of an alarm.
    is_loud: Mapped[bool] = mapped_column(default=False, server_default=false())
    sent_at: Mapped[datetime]
    # When the person closed the message, or when the call ended.
    seen_at: Mapped[datetime | None]

    __table_args__ = (Index("ix_notifications_sent_at", "sent_at"),)
