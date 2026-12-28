"""Background process: watches time limits and collars, carries out the escalation,
keeps devices and positions in step, and reports that it is alive.
"""

import asyncio
import logging
import signal
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.clock import utcnow
from app.config import get_settings
from app.db import SessionLocal, engine
from app.logs import configure_logging
from app.models import WorkerHeartbeat
from app.services import (
    collar_watch,
    dispatch,
    perimeter,
    rate_limit,
    retention,
    tracking,
    walks,
)
from app.services.traccar import Traccar, open_traccar
from app.services.watchdog import CLEAN_UP

logger = logging.getLogger(__name__)

TICK_SECONDS = 15
WATCH_SECONDS = 5
# People wait for these.
SEND_SECONDS = 2
SYNC_SECONDS = 60
CATCH_UP_SECONDS = 5 * 60
# How often it looks whether a day has passed.
CLEAN_UP_SECONDS = 10 * 60

CATCH_UP = "traccar_catch_up"
# Traccar gives up on a position within minutes, so the last hour is usually enough.
_RECENT = timedelta(hours=1)
# Every so often it looks further back, for collars that send a whole day at once.
_DAY = timedelta(days=1)
_DEEP = _DAY
_DEEP_EVERY = timedelta(hours=1)
_LONGEST = timedelta(days=7)


async def beat(name: str = "worker", at: datetime | None = None) -> None:
    now = at or utcnow()
    async with SessionLocal() as db:
        await db.execute(
            insert(WorkerHeartbeat)
            .values(name=name, last_beat_at=now)
            .on_conflict_do_update(
                index_elements=[WorkerHeartbeat.name],
                set_={"last_beat_at": now, "updated_at": now},
            )
        )
        await db.commit()


async def tick() -> None:
    async with SessionLocal() as db:
        await rate_limit.delete_expired(db)
        await db.commit()
    # Last: a tick that fails must not look alive.
    await beat()


async def clean_up() -> bool:
    """Once a day, also when the worker was restarted in the meantime."""
    now = utcnow()
    async with SessionLocal() as db:
        last = await db.scalar(
            select(WorkerHeartbeat.last_beat_at).where(WorkerHeartbeat.name == CLEAN_UP)
        )
    if last and now - last < _DAY:
        return False
    await retention.run()
    await beat(CLEAN_UP, now)
    return True


class CatchUp:
    """Remembers in the database how far it got, so an outage of any length is covered."""

    def __init__(self) -> None:
        self._deep_at: datetime | None = None

    async def run(self, traccar: Traccar) -> int:
        now = utcnow()
        async with SessionLocal() as db:
            last = await db.scalar(
                select(WorkerHeartbeat.last_beat_at).where(WorkerHeartbeat.name == CATCH_UP)
            )
        deep = self._deep_at is None or now - self._deep_at >= _DEEP_EVERY
        since = min(last or now, now) - (_DEEP if deep else _RECENT)
        missed = await tracking.catch_up(traccar, max(since, now - _LONGEST))
        await beat(CATCH_UP, now)
        if deep:
            self._deep_at = now
        return missed


async def _repeat(
    name: str, seconds: float, stop: asyncio.Event, job: Callable[[], Awaitable[object]]
) -> None:
    while not stop.is_set():
        try:
            await job()
        except Exception:
            # The database or Traccar may be restarting. /health shows it if this goes on.
            logger.exception("job failed", extra={"job": name})
        try:
            await asyncio.wait_for(stop.wait(), seconds)
        except TimeoutError:
            continue


async def main() -> None:
    configure_logging(get_settings().log_level)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stop.set)
    logger.info("worker started")
    catch_up = CatchUp()
    pace = perimeter.Pace()
    async with open_traccar() as traccar:
        # Separate, so that a slow Traccar does not hold up the rest.
        await asyncio.gather(
            _repeat("tick", TICK_SECONDS, stop, tick),
            _repeat("perimeter", WATCH_SECONDS, stop, perimeter.sweep),
            _repeat("walks", WATCH_SECONDS, stop, walks.sweep),
            _repeat("collars", WATCH_SECONDS, stop, collar_watch.sweep),
            _repeat("escalation", SEND_SECONDS, stop, dispatch.sweep),
            _repeat("pace", WATCH_SECONDS, stop, lambda: pace.run(traccar)),
            _repeat("sync", SYNC_SECONDS, stop, lambda: tracking.sync_devices(traccar)),
            _repeat("clean_up", CLEAN_UP_SECONDS, stop, clean_up),
            _repeat("catch_up", CATCH_UP_SECONDS, stop, lambda: catch_up.run(traccar)),
        )
    await engine.dispose()
    logger.info("worker stopped")


if __name__ == "__main__":
    asyncio.run(main())
