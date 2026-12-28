import enum
import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    false,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.pet import Pet
from app.models.types import GeographyPoint, Point, str_enum

# Used until a device reports how often it sends.
DEFAULT_INTERVAL_S = 60


class EquipmentStatus(enum.StrEnum):
    IN_STOCK = "IN_STOCK"
    # Set only by handing the device out, and ended only by taking it back.
    ASSIGNED = "ASSIGNED"
    IN_SERVICE = "IN_SERVICE"
    LOST = "LOST"
    RETIRED = "RETIRED"


class CollarType(enum.StrEnum):
    CLIP_ON = "CLIP_ON"
    CAT_BREAKAWAY = "CAT_BREAKAWAY"
    WATERPROOF = "WATERPROOF"
    REINFORCED = "REINFORCED"
    HARNESS = "HARNESS"


class ContractStatus(enum.StrEnum):
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"
    ENDED = "ENDED"


class PositionSource(enum.StrEnum):
    GPS = "GPS"
    WIFI = "WIFI"
    CELL = "CELL"


class Device(Base):
    """A GPS device. If it has a microphone, listening is never supported."""

    __tablename__ = "devices"

    imei: Mapped[str] = mapped_column(String(15), unique=True)
    # How the device names itself to Traccar, when that is not its IMEI. Many send a shorter number.
    tracker_id: Mapped[str | None] = mapped_column(String(20), unique=True)
    model: Mapped[str] = mapped_column(String(100))
    protocol: Mapped[str | None] = mapped_column(String(50))
    # Empty until Traccar accepts the device. The worker keeps trying.
    traccar_device_id: Mapped[int | None] = mapped_column(BigInteger, unique=True)
    sim_iccid: Mapped[str | None] = mapped_column(String(22))
    sim_phone: Mapped[str | None] = mapped_column(String(16))
    sim_operator: Mapped[str | None] = mapped_column(String(100))
    battery_percent: Mapped[int | None]
    # The limit in percent that people were last told about. Empty again after charging.
    battery_told: Mapped[int | None]
    # The last sign of life. A device can be connected without a new GPS fix.
    last_seen_at: Mapped[datetime | None]
    last_fix_at: Mapped[datetime | None]
    firmware: Mapped[str | None] = mapped_column(String(50))
    report_interval_s: Mapped[int | None]
    # What the device was last asked to use. Empty: it was never asked.
    asked_interval_s: Mapped[int | None]
    status: Mapped[EquipmentStatus] = mapped_column(
        str_enum(EquipmentStatus, "status"),
        default=EquipmentStatus.IN_STOCK,
        server_default="IN_STOCK",
    )
    supports_interval_command: Mapped[bool] = mapped_column(default=False, server_default=false())
    supports_tamper_alarm: Mapped[bool] = mapped_column(default=False, server_default=false())

    __table_args__ = (
        CheckConstraint("imei ~ '^[0-9]{15}$'", name="imei_format"),
        CheckConstraint("tracker_id ~ '^[A-Za-z0-9]{4,20}$'", name="tracker_id_format"),
        CheckConstraint("battery_percent BETWEEN 0 AND 100", name="battery_range"),
        CheckConstraint("report_interval_s > 0", name="interval_positive"),
    )

    @property
    def unique_id(self) -> str:
        """Its name in Traccar."""
        return self.tracker_id or self.imei


class Collar(Base):
    __tablename__ = "collars"

    inventory_code: Mapped[str] = mapped_column(String(50), unique=True)
    type: Mapped[CollarType] = mapped_column(str_enum(CollarType, "type"))
    size: Mapped[str | None] = mapped_column(String(20))
    total_weight_g: Mapped[int | None]
    status: Mapped[EquipmentStatus] = mapped_column(
        str_enum(EquipmentStatus, "status"),
        default=EquipmentStatus.IN_STOCK,
        server_default="IN_STOCK",
    )

    __table_args__ = (CheckConstraint("total_weight_g > 0", name="weight_positive"),)


class DeviceAssignment(Base):
    """Which pet wore which device, and when. Positions are assigned to pets by it."""

    __tablename__ = "device_assignments"

    device_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("devices.id"), index=True)
    collar_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("collars.id"), index=True)
    pet_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pets.id"), index=True)
    assigned_at: Mapped[datetime]
    returned_at: Mapped[datetime | None]
    condition_out: Mapped[str | None] = mapped_column(Text)
    condition_in: Mapped[str | None] = mapped_column(Text)
    deposit_note: Mapped[str | None] = mapped_column(Text)

    device: Mapped[Device] = relationship(lazy="joined")
    collar: Mapped[Collar | None] = relationship(lazy="joined")
    pet: Mapped[Pet] = relationship(lazy="joined")

    __table_args__ = (
        CheckConstraint("returned_at >= assigned_at", name="returned_after"),
        *(
            Index(
                f"uq_device_assignments_active_{name}",
                f"{name}_id",
                unique=True,
                postgresql_where=text("returned_at IS NULL"),
            )
            for name in ("device", "collar", "pet")
        ),
    )


class ServiceContract(Base):
    __tablename__ = "service_contracts"

    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("owners.id"), index=True)
    pet_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pets.id"), index=True)
    starts_on: Mapped[date]
    ends_on: Mapped[date | None]
    status: Mapped[ContractStatus] = mapped_column(
        str_enum(ContractStatus, "status"), default=ContractStatus.ACTIVE, server_default="ACTIVE"
    )
    # From the owner's invitation.
    terms_accepted_at: Mapped[datetime | None]

    __table_args__ = (
        CheckConstraint("ends_on >= starts_on", name="ends_after"),
        Index(
            "uq_service_contracts_current",
            "pet_id",
            unique=True,
            postgresql_where=text("status != 'ENDED'"),
        ),
    )


class Position(Base):
    __tablename__ = "positions"

    device_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("devices.id"))
    pet_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pets.id"))
    fix_time: Mapped[datetime]
    received_at: Mapped[datetime]
    location: Mapped[Point] = mapped_column(GeographyPoint)
    accuracy_m: Mapped[float | None]
    speed_kmh: Mapped[float | None]
    # False: only an approximate place, from Wi-Fi or the mobile network.
    is_gps_valid: Mapped[bool]
    source: Mapped[PositionSource | None] = mapped_column(str_enum(PositionSource, "source"))
    battery_percent: Mapped[int | None]
    raw: Mapped[dict[str, Any] | None] = mapped_column(JSONB)

    __table_args__ = (
        UniqueConstraint("device_id", "fix_time"),
        Index("ix_positions_pet_id_fix_time", "pet_id", text("fix_time DESC")),
        Index("ix_positions_location", "location", postgresql_using="gist"),
    )
