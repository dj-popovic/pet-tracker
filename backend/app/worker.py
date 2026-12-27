"""Background process. In phase 1 it only reports that it is alive and cleans up counters."""

import asyncio
import logging
import signal

from sqlalchemy.dialects.postgresql import insert

from app.clock import utcnow
from app.config import get_settings
from app.db import SessionLocal, engine
from app.logs import configure_logging
from app.models import WorkerHeartbeat
from app.services import rate_limit

logger = logging.getLogger(__name__)

TICK_SECONDS = 15


async def beat() -> None:
    now = utcnow()
    async with SessionLocal() as db:
        await db.execute(
            insert(WorkerHeartbeat)
            .values(name="worker", last_beat_at=now)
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


async def main() -> None:
    configure_logging(get_settings().log_level)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stop.set)
    logger.info("worker started")
    while not stop.is_set():
        try:
            await tick()
        except Exception:
            # The database may be restarting. /health shows it if this goes on.
            logger.exception("worker tick failed")
        try:
            await asyncio.wait_for(stop.wait(), TICK_SECONDS)
        except TimeoutError:
            continue
    await engine.dispose()
    logger.info("worker stopped")


if __name__ == "__main__":
    asyncio.run(main())
