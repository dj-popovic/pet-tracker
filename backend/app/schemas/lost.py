import uuid
from datetime import datetime

from pydantic import AwareDatetime, BaseModel

from app.models import AlarmResolution, LostKind
from app.schemas.common import In, OptionalNote


class LostReportIn(In):
    kind: LostKind
    last_seen_at: AwareDatetime | None = None
    last_seen_note: OptionalNote = None


class LostReportOut(BaseModel):
    id: uuid.UUID
    pet_id: uuid.UUID
    kind: LostKind
    reported_by: str
    reported_at: datetime
    last_seen_at: datetime | None
    last_seen_note: str | None
    closed_at: datetime | None


class LostReportClose(In):
    # FOUND, FALSE_ALARM or OTHER.
    resolution: AlarmResolution = AlarmResolution.FOUND
    note: OptionalNote = None
