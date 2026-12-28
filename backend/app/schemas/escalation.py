import uuid
from datetime import datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel

from app.models import Channel, DutyLevel, MessageStatus
from app.schemas.common import In, Out
from app.schemas.users import UserOut


class ShiftIn(In):
    user_id: uuid.UUID
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    level: DutyLevel


class ShiftOut(Out):
    id: uuid.UUID
    user: UserOut
    starts_at: datetime
    ends_at: datetime
    level: DutyLevel


class GapOut(BaseModel):
    starts_at: datetime
    ends_at: datetime


class DutyOut(BaseModel):
    """Those that are not over yet. An operator gets only their own."""

    shifts: list[ShiftOut]
    # When nobody is on duty in the next 7 days. Only for an admin.
    gaps: list[GapOut]


class MessageOut(Out):
    """A push, an SMS or a call. All of them are simulated for now: nothing leaves the system."""

    id: uuid.UUID
    channel: Channel
    status: MessageStatus
    recipient: str
    title: str
    body: str
    alarm_id: uuid.UUID | None
    is_loud: bool
    sent_at: datetime


class CallAnswerIn(In):
    """What the called person did."""

    answer: Literal["CONFIRMED", "VOICEMAIL", "NO_ANSWER"]


class NotificationsOut(Out):
    push_enabled: bool
    last_test_alarm_at: datetime | None


class NotificationsIn(In):
    push_enabled: bool
