import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.models import (
    CollarType,
    ContractStatus,
    EquipmentStatus,
    PetStatus,
    Point,
    Species,
)
from app.schemas.common import (
    BlankToNone,
    Date,
    In,
    OptionalNote,
    OptionalPhone,
    OptionalShortText,
    Out,
    ShortText,
    patch_of,
)
from app.schemas.perimeter import AlarmBrief, PerimeterOut
from app.schemas.pets import PhotoOut
from app.schemas.positions import PositionOut

# ASSIGNED comes only from handing the device out.
FreeStatus = Literal[
    EquipmentStatus.IN_STOCK,
    EquipmentStatus.IN_SERVICE,
    EquipmentStatus.LOST,
    EquipmentStatus.RETIRED,
]
TrackerId = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9]{4,20}$")]
Imei = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[0-9]{15}$")]


# --- equipment -------------------------------------------------------------


class DeviceFields(In):
    model: ShortText
    # Empty: it sends its IMEI.
    tracker_id: Annotated[TrackerId | None, BlankToNone] = None
    sim_iccid: Annotated[
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=22)] | None, BlankToNone
    ] = None
    sim_phone: OptionalPhone = None
    sim_operator: OptionalShortText = None
    firmware: Annotated[
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=50)] | None, BlankToNone
    ] = None
    report_interval_s: Annotated[int, Field(ge=5, le=86_400)] | None = None
    supports_interval_command: bool = False
    supports_tamper_alarm: bool = False


class DeviceIn(DeviceFields):
    # Cannot be changed later: positions and Traccar are tied to it.
    imei: Imei


class DeviceEdit(DeviceFields):
    status: EquipmentStatus


DevicePatch = patch_of(DeviceEdit, "DevicePatch")


class CollarIn(In):
    inventory_code: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)
    ]
    type: CollarType
    size: Annotated[
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=20)] | None, BlankToNone
    ] = None
    total_weight_g: Annotated[int, Field(gt=0, le=5000)] | None = None


class CollarEdit(CollarIn):
    status: EquipmentStatus


CollarPatch = patch_of(CollarEdit, "CollarPatch")


class CollarOut(Out):
    id: uuid.UUID
    inventory_code: str
    type: CollarType
    size: str | None
    total_weight_g: int | None
    status: EquipmentStatus


class AssignIn(In):
    pet_id: uuid.UUID
    collar_id: uuid.UUID | None = None
    condition_out: OptionalNote = None
    deposit_note: OptionalNote = None


class ReturnIn(In):
    condition_in: OptionalNote = None
    # Where the device and the collar go next.
    status: FreeStatus = EquipmentStatus.IN_STOCK


class AssignmentOut(Out):
    id: uuid.UUID
    pet_id: uuid.UUID
    pet_name: str
    owner_name: str
    device_id: uuid.UUID
    imei: str
    collar: CollarOut | None
    assigned_at: datetime
    returned_at: datetime | None
    condition_out: str | None
    condition_in: str | None
    deposit_note: str | None


class DeviceOut(Out):
    id: uuid.UUID
    imei: str
    tracker_id: str | None
    model: str
    protocol: str | None
    # False: Traccar does not know the device yet, so it cannot send positions.
    is_registered: bool
    sim_iccid: str | None
    sim_phone: str | None
    sim_operator: str | None
    battery_percent: int | None
    last_seen_at: datetime | None
    last_fix_at: datetime | None
    firmware: str | None
    report_interval_s: int | None
    status: EquipmentStatus
    supports_interval_command: bool
    supports_tamper_alarm: bool
    offline_at: datetime | None
    assignment: AssignmentOut | None


# --- contracts -------------------------------------------------------------


class ContractIn(In):
    starts_on: Date
    ends_on: Date | None = None
    status: ContractStatus = ContractStatus.ACTIVE


ContractPatch = patch_of(ContractIn, "ContractPatch")


class ContractOut(Out):
    id: uuid.UUID
    starts_on: date
    ends_on: date | None
    status: ContractStatus
    terms_accepted_at: datetime | None


# --- positions -------------------------------------------------------------


class LiveDeviceOut(BaseModel):
    id: uuid.UUID
    imei: str
    model: str
    collar_type: CollarType | None
    battery_percent: int | None
    last_seen_at: datetime | None
    # From this moment on, unless the device reports, it counts as offline.
    offline_at: datetime | None
    can_locate: bool


class LivePetOut(BaseModel):
    """A pet that wears a device now."""

    pet_id: uuid.UUID
    name: str
    species: Species
    status: PetStatus
    microchip_number: str | None
    photo: PhotoOut | None
    owner_name: str
    owner_phone: str
    residence: Point | None
    device: LiveDeviceOut
    # The last place confirmed by GPS.
    position: PositionOut | None
    # From this moment on `position` is old and must not be shown as current.
    stale_at: datetime | None
    # Only when it is newer than `position`.
    approximate: PositionOut | None
    # Empty: nobody has drawn it, so there can be no alarm when the pet leaves.
    perimeter: PerimeterOut | None
    alarms: list[AlarmBrief]


class LiveOut(BaseModel):
    # For comparing with `offline_at` and `stale_at` when the phone's clock is wrong.
    server_time: datetime
    pets: list[LivePetOut]


class LiveMessage(BaseModel):
    """What `/api/ws/live` sends.

    `ready` after a successful login, `pets` when something changed (`removed`: pets that no
    longer wear a device), `reload` when messages may have been lost, and `ping`.
    """

    type: Literal["ready", "pets", "reload", "ping"]
    server_time: datetime
    pets: list[LivePetOut] = []
    removed: list[uuid.UUID] = []


class HistoryOut(BaseModel):
    points: list[PositionOut]
    # More than `points` when some were left out because the period is long.
    total: int
