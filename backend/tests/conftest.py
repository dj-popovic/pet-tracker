import os
from collections.abc import AsyncIterator, Awaitable, Callable

import psycopg
import pytest
from sqlalchemy.engine import make_url

# The tests own this database: it is dropped and recreated on every run.
TEST_DB_NAME = "pet_tracker_test"
ADMIN_URL = make_url(
    os.environ.get("TEST_DATABASE_ADMIN_URL", "postgresql+psycopg://test:test@127.0.0.1:5433/test")
)
TEST_URL = ADMIN_URL.set(database=TEST_DB_NAME)

# Must be set before anything from `app` is imported.
os.environ["DATABASE_URL"] = TEST_URL.render_as_string(hide_password=False)
os.environ["SECRET_KEY"] = "test-secret-key-that-is-long-enough-0123456789"
os.environ["ENVIRONMENT"] = "test"

import httpx
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from alembic import command
from app.db import SessionLocal, engine
from app.main import app
from app.models import Base, Role, User
from app.notifications.email import EmailMessage, get_email_provider
from app.services.passwords import hash_password

PASSWORD = "Ispravna-lozinka-1"


@pytest.fixture(scope="session", autouse=True)
def database() -> None:
    dsn = ADMIN_URL.set(drivername="postgresql").render_as_string(hide_password=False)
    with psycopg.connect(dsn, autocommit=True) as conn:
        conn.execute(f'DROP DATABASE IF EXISTS "{TEST_DB_NAME}" WITH (FORCE)')
        conn.execute(f'CREATE DATABASE "{TEST_DB_NAME}"')
    command.upgrade(Config("alembic.ini"), "head")


@pytest.fixture(autouse=True)
async def clean_tables(database: None) -> AsyncIterator[None]:
    yield
    names = ", ".join(t.name for t in Base.metadata.sorted_tables)
    async with engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {names} CASCADE"))


@pytest.fixture
async def db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session


class Outbox:
    def __init__(self) -> None:
        self.messages: list[EmailMessage] = []

    async def send(self, message: EmailMessage) -> None:
        self.messages.append(message)


@pytest.fixture
def outbox() -> Outbox:
    return Outbox()


@pytest.fixture
async def client(outbox: Outbox) -> AsyncIterator[httpx.AsyncClient]:
    app.dependency_overrides[get_email_provider] = lambda: outbox
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as c:
        yield c
    app.dependency_overrides.clear()


MakeUser = Callable[..., Awaitable[User]]


@pytest.fixture
def make_user(db: AsyncSession) -> MakeUser:
    async def _make(role: Role = Role.OWNER, email: str | None = None, **extra: object) -> User:
        values: dict[str, object] = {
            "email": email or f"{role.value.lower()}@example.com",
            "role": role,
            "first_name": "Ana",
            "last_name": "Anić",
            "phone": "+381601234567",
            "password_hash": hash_password(PASSWORD),
        }
        user = User(**(values | extra))
        db.add(user)
        await db.commit()
        return user

    return _make


async def login(client: httpx.AsyncClient, email: str, kind: str = "MOBILE") -> httpx.Response:
    return await client.post(
        "/api/auth/login", json={"email": email, "password": PASSWORD, "client": kind}
    )


async def bearer(client: httpx.AsyncClient, email: str) -> dict[str, str]:
    response = await login(client, email)
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['tokens']['access_token']}"}
