import uuid
from datetime import datetime
from typing import Annotated

from pydantic import AwareDatetime, BaseModel, Field

from app.models import (
    AcknowledgedVia,
    AlarmEventType,
    AlarmResolution,
    AlarmSeverity,
    AlarmStatus,
    AlarmType,
    PauseReason,
    PerimeterMode,
    PerimeterShape,
    PetPositionState,
    Point,
)
from app.schemas.common import In, Note, OptionalNote, ShortText
from app.schemas.escalation import MessageOut
from app.schemas.pets import PhotoOut
from app.schemas.positions import PositionOut
from app.services.escalation import StepKind

MIN_RADIUS_M = 30


class PerimeterIn(In):
    """A circle has `center` and `radius_m`, a polygon has `points`."""

    name: ShortText
    shape: PerimeterShape
    center: Point | None = None
    radius_m: Annotated[float, Field(ge=MIN_RADIUS_M, le=10_000)] | None = None
    # The corners in order, each of them once.
    points: Annotated[list[Point], Field(max_length=200)] = Field(default_factory=list)
    # Empty: the usual tolerance from the settings.
    buffer_m: Annotated[float, Field(ge=0, le=100)] | None = None


class PauseIn(In):
    reason: PauseReason
    resume_at: AwareDatetime


class ResumeIn(In):
    # The owner knows that the pet is outside, or that nobody knows where it is.
    confirm_outside: bool = False


class PauseOut(BaseModel):
    reason: PauseReason
    since: datetime
    # In the past: the walk is over its time, and the owner has not answered.
    until: datetime


class PerimeterOut(BaseModel):
    id: uuid.UUID
    name: str
    shape: PerimeterShape
    center: Point | None
    radius_m: float | None
    # Empty for a circle.
    points: list[Point]
    buffer_m: float
    # When this version was drawn.
    created_at: datetime
    state: PerimeterMode
    # Empty while the perimeter guards.
    pause: PauseOut | None
    position_state: PetPositionState


class AlarmBrief(BaseModel):
    """An alarm that is not closed, for the live map."""

    id: uuid.UUID
    type: AlarmType
    severity: AlarmSeverity
    status: AlarmStatus
    confirmed: bool
    opened_at: datetime
    returned_at: datetime | None


class AlarmOut(AlarmBrief):
    pet_id: uuid.UUID
    pet_name: str
    photo: PhotoOut | None
    owner_name: str
    owner_phone: str
    # The place that opened it. It may have been old already: compare it with `opened_at`.
    position: PositionOut | None
    # From the perimeter.
    distance_m: int | None
    # Only for LOW_BATTERY.
    battery_percent: int | None
    # The owner asked for help or stopped answering, and nobody has taken it over since.
    help_needed_at: datetime | None
    acknowledged_by: str | None
    acknowledged_via: AcknowledgedVia | None
    acknowledged_at: datetime | None
    # Empty for an alarm that the system closed.
    resolved_by: str | None
    resolved_at: datetime | None
    resolution: AlarmResolution | None
    resolution_note: str | None


class AlarmEventOut(BaseModel):
    id: uuid.UUID
    type: AlarmEventType
    at: datetime
    # Empty when the system did it.
    actor: str | None
    note: str | None


class DutyContact(BaseModel):
    name: str
    phone: str


class NextStepOut(BaseModel):
    # REPEAT for each of the repeated calls.
    step: StepKind
    due_at: datetime


class AlarmDetailOut(AlarmOut):
    # Oldest first.
    events: list[AlarmEventOut]
    # The owner is asked whether they need help.
    help_offered: bool
    # Whom to call now: the first operator on duty. Only while the alarm is open.
    duty: DutyContact | None
    # What was sent and what comes next, only for the staff.
    messages: list[MessageOut]
    next_steps: list[NextStepOut]


class NoteIn(In):
    note: Note


class ResolveIn(In):
    resolution: AlarmResolution
    note: OptionalNote = None
