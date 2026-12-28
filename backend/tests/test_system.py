import io
import json
import logging
from datetime import timedelta

import httpx
import pytest
from alembic.config import Config
from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from alembic import command
from app import seed, worker
from app.clock import utcnow
from app.config import Settings
from app.logs import JsonFormatter
from app.main import app
from app.models import Role, User, WorkerHeartbeat
from app.services.traccar import get_traccar


class Traccar:
    down = False

    async def ping(self) -> None:
        if self.down:
            raise httpx.ConnectError("down")


async def test_health_needs_everything_alive(client: httpx.AsyncClient, db: AsyncSession) -> None:
    traccar = Traccar()
    app.dependency_overrides[get_traccar] = lambda: traccar
    down = await client.get("/health")
    assert down.status_code == 503
    assert down.json()["checks"] == {"database": "ok", "worker": "down", "traccar": "ok"}

    # The other thing that is remembered in the same table does not count.
    await worker.beat(worker.CATCH_UP)
    assert (await client.get("/health")).status_code == 503

    await worker.beat()
    assert (await client.get("/health")).status_code == 200

    traccar.down = True
    assert (await client.get("/health")).json()["checks"]["traccar"] == "down"
    traccar.down = False

    await db.execute(update(WorkerHeartbeat).values(last_beat_at=utcnow() - timedelta(minutes=3)))
    await db.commit()
    assert (await client.get("/health")).status_code == 503


async def test_seed_is_repeatable(db: AsyncSession) -> None:
    first = await seed.run()
    second = await seed.run()
    roles = (await db.scalars(select(User.role))).all()
    assert {r: roles.count(r) for r in Role} == {Role.ADMIN: 1, Role.OPERATOR: 2, Role.OWNER: 5}
    assert [a.email for a in first] == [a.email for a in second]
    assert len({a.password for a in first}) == 8


def production(**extra: object) -> Settings:
    values = {"database_url": "postgresql+psycopg://x", "secret_key": "s" * 40}
    values |= {"traccar_api_token": "t" * 20, "traccar_forward_token": "t" * 20}
    return Settings(**(values | {"environment": "production"} | extra))  # type: ignore[arg-type]


def test_production_refuses_unsafe_settings() -> None:
    with pytest.raises(ValidationError, match="email"):
        production(email_provider="log")
    with pytest.raises(ValidationError):
        production(secret_key="short")


def test_logs_are_json() -> None:
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(JsonFormatter())
    logger = logging.Logger("t")
    logger.addHandler(handler)
    logger.info("hello", extra={"pet": "Reks"})
    line = json.loads(stream.getvalue())
    assert line["message"] == "hello" and line["pet"] == "Reks" and line["level"] == "INFO"


def test_models_match_migrations() -> None:
    command.check(Config("alembic.ini"))
