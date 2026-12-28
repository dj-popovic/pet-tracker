import logging
from datetime import timedelta

from fastapi import APIRouter, Response
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.clock import utcnow
from app.db import SessionLocal
from app.models import WorkerHeartbeat
from app.schemas.auth import HealthOut
from app.services.traccar import TraccarDep, TraccarError

router = APIRouter(tags=["system"])
logger = logging.getLogger(__name__)

WORKER_TIMEOUT = timedelta(minutes=2)


@router.get("/health")
async def health(response: Response, traccar: TraccarDep) -> HealthOut:
    checks = {"database": "down", "worker": "down", "traccar": "down"}
    try:
        async with SessionLocal() as db:
            last_beat = await db.scalar(
                select(WorkerHeartbeat.last_beat_at).where(WorkerHeartbeat.name == "worker")
            )
        checks["database"] = "ok"
        if last_beat and utcnow() - last_beat < WORKER_TIMEOUT:
            checks["worker"] = "ok"
    except (SQLAlchemyError, OSError):
        logger.exception("health check: database")
    try:
        await traccar.ping()
        checks["traccar"] = "ok"
    except TraccarError:
        logger.warning("health check: Traccar does not answer")
    healthy = all(value == "ok" for value in checks.values())
    if not healthy:
        response.status_code = 503
    return HealthOut(status="ok" if healthy else "down", checks=checks)
