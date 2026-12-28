import enum
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, Enum, ForeignKey, Index, String, Text, text, true
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.pet import Pet
from app.models.tracking import Position
from app.models.types import str_enum
from app.models.user import User


class AlarmType(enum.StrEnum):
    PERIMETER_EXIT = "PERIMETER_EXIT"
    PET_REPORTED_LOST = "PET_REPORTED_LOST"
    COLLAR_REMOVED = "COLLAR_REMOVED"
    DEVICE_OFFLINE = "DEVICE_OFFLINE"
    WALK_OVERDUE = "WALK_OVERDUE"
    LOW_BATTERY = "LOW_BATTERY"


class AlarmSeverity(enum.StrEnum):
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class AlarmStatus(enum.StrEnum):
    OPEN = "OPEN"
    # Somebody is taking care of it.
    ACKNOWLEDGED = "ACKNOWLEDGED"
    RESOLVED = "RESOLVED"


class AlarmResolution(enum.StrEnum):
    RETURNED = "RETURNED"
    FOUND = "FOUND"
    FALSE_ALARM = "FALSE_ALARM"
    OWNER_WALK = "OWNER_WALK"
    STOLEN = "STOLEN"
    OTHER = "OTHER"


class AcknowledgedVia(enum.StrEnum):
    APP = "APP"
    PANEL = "PANEL"
    CALL = "CALL"


class AlarmEventType(enum.StrEnum):
    OPENED = "OPENED"
    # A second position confirmed an alarm that was opened without one.
    CONFIRMED = "CONFIRMED"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    RETURNED = "RETURNED"
    LEFT_AGAIN = "LEFT_AGAIN"
    # The search goes on under an alarm of its own.
    LOST_REPORTED = "LOST_REPORTED"
    # A weak battery got weaker, or the pet is out while its collar is silent.
    RAISED = "RAISED"
    PUSH_SENT = "PUSH_SENT"
    SMS_SENT = "SMS_SENT"
    CALL_STARTED = "CALL_STARTED"
    CALL_VOICEMAIL = "CALL_VOICEMAIL"
    CALL_NO_ANSWER = "CALL_NO_ANSWER"
    # The owner took the alarm over, but the pet is still out.
    HELP_OFFERED = "HELP_OFFERED"
    HELP_NEEDED = "HELP_NEEDED"
    # From the owner, who did not answer, to the operator on duty.
    HANDED_OVER = "HANDED_OVER"
    NOTE = "NOTE"
    RESOLVED = "RESOLVED"


class Alarm(Base):
    __tablename__ = "alarms"

    pet_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pets.id"), index=True)
    device_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("devices.id"))
    type: Mapped[AlarmType] = mapped_column(
        Enum(AlarmType, native_enum=False, create_constraint=True, length=32, name="type")
    )
    severity: Mapped[AlarmSeverity] = mapped_column(str_enum(AlarmSeverity, "severity"))
    status: Mapped[AlarmStatus] = mapped_column(
        str_enum(AlarmStatus, "status"), default=AlarmStatus.OPEN, server_default="OPEN"
    )
    opened_at: Mapped[datetime]
    # False: the escape was suspected, and then the signal was lost.
    confirmed: Mapped[bool] = mapped_column(default=True, server_default=true())
    acknowledged_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    acknowledged_via: Mapped[AcknowledgedVia | None] = mapped_column(
        str_enum(AcknowledgedVia, "acknowledged_via")
    )
    # A backup contact has no account.
    acknowledged_contact: Mapped[str | None] = mapped_column(String(200))
    acknowledged_at: Mapped[datetime | None]
    # The owner asked for help or stopped answering. Empty again when somebody takes it over.
    help_needed_at: Mapped[datetime | None]
    # Since when the pet is back inside. Empty again if it leaves again.
    returned_at: Mapped[datetime | None]
    # Empty when the system did it.
    resolved_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    resolved_at: Mapped[datetime | None]
    resolution: Mapped[AlarmResolution | None] = mapped_column(
        str_enum(AlarmResolution, "resolution")
    )
    resolution_note: Mapped[str | None] = mapped_column(Text)
    trigger_position_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("positions.id"), index=True
    )
    details: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'"))

    pet: Mapped[Pet] = relationship(lazy="joined")
    trigger_position: Mapped[Position | None] = relationship(lazy="joined")
    acknowledged_by: Mapped[User | None] = relationship(
        lazy="joined", foreign_keys=[acknowledged_by_id]
    )
    resolved_by: Mapped[User | None] = relationship(lazy="joined", foreign_keys=[resolved_by_id])

    __table_args__ = (
        CheckConstraint(
            "(status = 'RESOLVED') = (resolved_at IS NOT NULL AND resolution IS NOT NULL)",
            name="resolved_complete",
        ),
        Index("ix_alarms_status_opened_at", "status", text("opened_at DESC")),
        Index(
            "uq_alarms_open",
            "pet_id",
            "type",
            unique=True,
            postgresql_where=text("status != 'RESOLVED'"),
        ),
    )


class AlarmEvent(Base):
    """The timeline of an alarm. Rows are only ever added."""

    __tablename__ = "alarm_events"

    alarm_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("alarms.id"), index=True)
    type: Mapped[AlarmEventType] = mapped_column(str_enum(AlarmEventType, "type"))
    at: Mapped[datetime]
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str | None] = mapped_column(Text)

    actor: Mapped[User | None] = relationship(lazy="joined")
