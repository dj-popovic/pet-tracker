from datetime import datetime

from pydantic import BaseModel

from app.models import PositionSource


class PositionOut(BaseModel):
    time: datetime
    lat: float
    lon: float
    accuracy_m: float | None
    speed_kmh: float | None
    # False: an approximate place from Wi-Fi or the mobile network.
    is_gps_valid: bool
    source: PositionSource | None
