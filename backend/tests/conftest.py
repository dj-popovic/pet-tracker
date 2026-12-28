import os
import tempfile
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, tzinfo

import psycopg
import pytest
from sqlalchemy.engine import make_url

# The tests own this database: it is dropped and recreated on every run.
# With `pytest -n`, each process has its own.
_WORKER = os.environ.get("PYTEST_XDIST_WORKER", "")
TEST_DB_NAME = "pet_tracker_test" + (f"_{_WORKER}" if _WORKER else "")
ADMIN_URL = make_url(
    os.environ.get("TEST_DATABASE_ADMIN_URL", "postgresql+psycopg://test:test@127.0.0.1:5433/test")
)
TEST_URL = ADMIN_URL.set(database=TEST_DB_NAME)

# Must be set before anything from `app` is imported.
os.environ["DATABASE_URL"] = TEST_URL.render_as_string(hide_password=False)
os.environ["SECRET_KEY"] = "test-secret-key-that-is-long-enough-0123456789"
os.environ["TRACCAR_API_TOKEN"] = "test-traccar-api-token"
os.environ["TRACCAR_FORWARD_TOKEN"] = "test-traccar-forward-token"
os.environ["ENVIRONMENT"] = "test"
os.environ["MEDIA_DIR"] = tempfile.mkdtemp(prefix="pet-tracker-media-")

import httpx
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from alembic import command
from app.db import SessionLocal, engine
from app.main import app
from app.models import Base, Owner, Pet, Role, Species, User
from app.notifications.email import EmailMessage, get_email_provider
from app.services.auth import issue_mobile_tokens
from app.services.passwords import hash_password

PASSWORD = "Ispravna-lozinka-1"
PASSWORD_HASH = hash_password(PASSWORD)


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
            "password_hash": PASSWORD_HASH,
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


@dataclass
class People:
    """Two owners with a dog each, and the staff, all logged in."""

    ana: Owner
    rex: Pet
    nikola: Owner
    bela: Pet
    as_ana: dict[str, str]
    as_nikola: dict[str, str]
    as_operator: dict[str, str]
    as_admin: dict[str, str]


@pytest.fixture
async def people(db: AsyncSession, make_user: MakeUser) -> People:
    owners, pets = [], []
    for name, last_name, pet_name in (("ana", "Šarić", "Reks"), ("nikola", "Jović", "Bela")):
        user = await make_user(Role.OWNER, email=f"{name}@example.com", last_name=last_name)
        owner = Owner(user=user, address="Dunavska 1", city="Novi Sad", notes="Interna beleška")
        pet = Pet(
            owner=owner,
            name=pet_name,
            species=Species.DOG,
            weight_kg=20,
            color="crna",
            is_microchipped=False,
            residence_address="Dunavska 1, Novi Sad",
        )
        db.add_all([owner, pet])
        owners.append(owner)
        pets.append(pet)
    await db.commit()
    operator = await make_user(Role.OPERATOR)
    admin = await make_user(Role.ADMIN)

    async def _login(user: User) -> dict[str, str]:
        # Without the password check, which is slow on purpose.
        tokens = await issue_mobile_tokens(db, user.id)
        return {"Authorization": f"Bearer {tokens.access_token}"}

    result = People(
        ana=owners[0],
        rex=pets[0],
        nikola=owners[1],
        bela=pets[1],
        as_ana=await _login(owners[0].user),
        as_nikola=await _login(owners[1].user),
        as_operator=await _login(operator),
        as_admin=await _login(admin),
    )
    await db.commit()
    return result


class Clock:
    """Time that moves only when the test says so."""

    def __init__(self, now: datetime) -> None:
        self.time = now

    def now(self, tz: tzinfo | None = None) -> datetime:
        return self.time.astimezone(tz)

    def advance(self, **delta: float) -> None:
        self.time += timedelta(**delta)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    # Every module asks app.clock.utcnow, and that one asks this name.
    result = Clock(datetime.now(UTC).replace(microsecond=0))
    monkeypatch.setattr("app.clock.datetime", result)
    return result
