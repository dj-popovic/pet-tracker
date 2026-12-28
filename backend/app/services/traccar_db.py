"""Deleting from Traccar's own database. Its API cannot do that, and has no setting for it."""

from datetime import UTC, datetime

import psycopg
from sqlalchemy.engine import make_url

from app.config import get_settings

DATABASE = "traccar"


def _address() -> str:
    # It is on our server, and our database user may enter it.
    url = make_url(get_settings().database_url).set(drivername="postgresql", database=DATABASE)
    return url.render_as_string(hide_password=False)


def _time(moment: datetime) -> datetime:
    # Traccar's columns have no time zone.
    return moment.astimezone(UTC).replace(tzinfo=None)


async def delete_before(moment: datetime) -> int:
    """Old positions and events. The last position of a device stays: Traccar compares with it."""
    async with await psycopg.AsyncConnection.connect(_address()) as conn:
        cursor = await conn.execute(
            "DELETE FROM tc_positions p WHERE servertime < %s"
            " AND NOT EXISTS (SELECT FROM tc_devices d WHERE d.positionid = p.id)",
            (_time(moment),),
        )
        await conn.execute("DELETE FROM tc_events WHERE eventtime < %s", (_time(moment),))
        return cursor.rowcount


async def delete_device_history(device_id: int, since: datetime, until: datetime) -> None:
    """What a device sent while one pet wore it."""
    period = (device_id, _time(since), _time(until))
    async with await psycopg.AsyncConnection.connect(_address()) as conn:
        await conn.execute(
            "UPDATE tc_devices SET positionid = NULL WHERE positionid IN (SELECT id"
            " FROM tc_positions WHERE deviceid = %s AND fixtime BETWEEN %s AND %s)",
            period,
        )
        await conn.execute(
            "DELETE FROM tc_positions WHERE deviceid = %s AND fixtime BETWEEN %s AND %s", period
        )
        await conn.execute(
            "DELETE FROM tc_events WHERE deviceid = %s AND eventtime BETWEEN %s AND %s", period
        )
