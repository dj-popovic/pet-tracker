"""Tells the admins when a part of the system stops. It runs in the API, because the worker cannot
report its own end. A whole server that is down is noticed only by the outside service that
watches GET /health (docs/SERVER.md).
"""

import asyncio
import logging
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.db import SessionLocal
from app.models import Channel, Notification, Role, User, WorkerHeartbeat
from app.services.messages import person, send

logger = logging.getLogger(__name__)

EVERY_S = 30
WORKER = "worker"
# The daily deletion of old data (services/retention.py).
CLEAN_UP = "retention"
WORKER_TIMEOUT = timedelta(minutes=2)
# Written by infra/backup/backup.sh. Without that row there were never any backups to watch.
BACKUP = "backup"
BACKUP_TIMEOUT = timedelta(hours=36)

_WATCHED = (
    (
        WORKER,
        WORKER_TIMEOUT,
        "Čuvanje ne radi",
        "Proces „worker“ na serveru je stao. Alarmi se ne šalju dok se ne pokrene ponovo.",
    ),
    (
        BACKUP,
        BACKUP_TIMEOUT,
        "Nema rezervne kopije",
        "Poslednja rezervna kopija baze je starija od 36 sati. Proverite server.",
    ),
)


async def last_beats(db: AsyncSession) -> dict[str, datetime]:
    rows = await db.execute(select(WorkerHeartbeat.name, WorkerHeartbeat.last_beat_at))
    return {name: at for name, at in rows}


async def check() -> list[str]:
    """Returns what was reported now. Each stop is reported once."""
    reported = []
    async with SessionLocal() as db:
        # One at a time, when several API processes run.
        await db.execute(select(func.pg_advisory_xact_lock(func.hashtext("watchdog"))))
        beats = await last_beats(db)
        for name, timeout, title, body in _WATCHED:
            last = beats.get(name)
            if last is None or utcnow() - last < timeout:
                continue
            told = select(Notification.id).where(
                Notification.title == title, Notification.sent_at > last
            )
            if await db.scalar(told.limit(1)):
                continue
            admins = await db.scalars(select(User).where(User.role == Role.ADMIN, User.is_active))
            send(db, Channel.PUSH, [person(user) for user in admins], title, body, loud=True)
            logger.error("a part of the system stopped", extra={"part": name})
            reported.append(name)
        await db.commit()
    return reported


async def watch() -> None:
    while True:
        await asyncio.sleep(EVERY_S)
        try:
            await check()
        except Exception:
            # The database may be restarting. /health shows it.
            logger.exception("watchdog failed")
