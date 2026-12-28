from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import admin
from app.api.deps import CSRF_COOKIE, CSRF_HEADER
from app.config import get_settings
from app.models import AuditLog, Role, User
from app.services import totp
from tests.conftest import PASSWORD, Clock, MakeUser, People, login

EMAIL = "operator@example.com"


@pytest.fixture
def required(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "require_totp", True)


def test_codes_match_the_standard() -> None:
    # RFC 6238, appendix B, the last six digits.
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    for at, code in ((59, "287082"), (1111111109, "081804"), (20000000000, "353130")):
        moment = datetime.fromtimestamp(at, UTC)
        assert totp.code(secret, totp.step_at(moment)) == code
        assert totp.matching_step(secret, f"{code[:3]} {code[3:]}", moment)
        assert totp.matching_step(secret, code, moment + timedelta(seconds=30))
        assert totp.matching_step(secret, code, moment + timedelta(seconds=90)) is None


async def send(client: httpx.AsyncClient, method: str, path: str, **options: object):
    headers = {CSRF_HEADER: client.cookies.get(CSRF_COOKIE, "")}
    return await client.request(method, path, headers=headers, **options)


async def turn_on(client: httpx.AsyncClient, clock: Clock) -> str:
    """Logs in to the panel and turns it on. Returns the secret."""
    assert (await login(client, EMAIL, "PANEL")).status_code == 200
    begun = await send(client, "POST", "/api/auth/totp", json={"password": PASSWORD})
    assert begun.status_code == 200, begun.text
    assert begun.json()["qr_code"].startswith("data:image/svg+xml")
    secret = str(begun.json()["secret"])
    body = {"code": totp.code(secret, totp.step_at(clock.time))}
    done = await send(client, "POST", "/api/auth/totp/confirm", json=body)
    assert done.status_code == 200, done.text
    assert done.json()["totp_enabled"]
    return secret


async def second(client: httpx.AsyncClient, code: str | None, kind: str = "PANEL"):
    body = {"email": EMAIL, "password": PASSWORD, "client": kind, "totp_code": code}
    return await client.post("/api/auth/login", json=body)


async def test_two_steps(
    client: httpx.AsyncClient, db: AsyncSession, make_user: MakeUser, clock: Clock
) -> None:
    user = await make_user(Role.OPERATOR)
    phone = await login(client, EMAIL)
    bearer = {"Authorization": f"Bearer {phone.json()['tokens']['access_token']}"}
    secret = await turn_on(client, clock)
    # This panel stays logged in, and logins from before are over.
    assert (await client.get("/api/me")).json()["totp_enabled"]
    client.cookies.clear()
    assert (await client.get("/api/me", headers=bearer)).status_code == 401

    stored = await db.scalar(select(User.totp_secret).where(User.id == user.id))
    assert stored and secret not in stored

    code = totp.code(secret, totp.step_at(clock.time))
    assert (await second(client, None)).json()["code"] == "totp_required"
    # The code that turned it on does not work again.
    assert (await second(client, code)).json()["code"] == "totp_invalid"
    clock.advance(seconds=30)
    code = totp.code(secret, totp.step_at(clock.time))
    assert (await second(client, code, "MOBILE")).status_code == 200
    assert (await second(client, code)).json()["code"] == "totp_invalid"
    # Without the password a code says nothing.
    wrong = {"email": EMAIL, "password": "x", "client": "PANEL", "totp_code": code}
    assert (await client.post("/api/auth/login", json=wrong)).json()["code"] == (
        "invalid_credentials"
    )


async def test_guessing_stops(client: httpx.AsyncClient, make_user: MakeUser, clock: Clock) -> None:
    await make_user(Role.OPERATOR)
    secret = await turn_on(client, clock)
    clock.advance(seconds=30)
    code = totp.code(secret, totp.step_at(clock.time))
    wrong = f"{(int(code) + 1) % 1_000_000:06}"
    answers = [(await second(client, wrong)).status_code for _ in range(6)]
    assert answers == [401] * 5 + [429]
    # The right one no longer helps.
    assert (await second(client, code)).status_code == 429


async def test_setup_needs_the_password(client: httpx.AsyncClient, make_user: MakeUser) -> None:
    await make_user(Role.OPERATOR)
    await login(client, EMAIL, "PANEL")
    refused = await send(client, "POST", "/api/auth/totp", json={"password": "pogresna"})
    assert refused.status_code == 403
    assert refused.json()["fields"] == {"password": "wrong_password"}
    early = await send(client, "POST", "/api/auth/totp/confirm", json={"code": "123456"})
    assert early.json()["code"] == "totp_not_started"


@pytest.mark.usefixtures("required")
async def test_nothing_else_works_before_the_setup(
    client: httpx.AsyncClient, people: People, clock: Clock
) -> None:
    for headers in (people.as_operator, people.as_admin):
        refused = await client.get("/api/pets", headers=headers)
        assert (refused.status_code, refused.json()["code"]) == (403, "totp_setup_required")
        assert (await client.get("/api/me", headers=headers)).json()["totp_setup_required"]
    # Owners have no second step.
    assert (await client.get("/api/pets", headers=people.as_ana)).status_code == 200
    assert (await client.post("/api/auth/totp", headers=people.as_ana, json={"password": "x"})
    ).status_code == 403  # fmt: skip
    # It is set up in the panel, not on the phone.
    assert (await login(client, EMAIL)).json()["code"] == "totp_setup_required"
    await turn_on(client, clock)
    assert (await client.get("/api/pets")).status_code == 200


async def test_an_admin_helps_after_a_lost_phone(
    client: httpx.AsyncClient, db: AsyncSession, people: People, clock: Clock
) -> None:
    await turn_on(client, clock)
    client.cookies.clear()
    user = await db.scalar(select(User).where(User.email == EMAIL))
    me = (await client.get("/api/me", headers=people.as_admin)).json()
    assert user
    path = f"/api/users/{user.id}/totp"
    assert (await client.delete(path, headers=people.as_ana)).status_code == 403
    own = await client.delete(f"/api/users/{me['id']}/totp", headers=people.as_admin)
    assert own.json()["code"] == "own_totp"
    listed = await client.get(f"/api/users/{user.id}", headers=people.as_admin)
    assert listed.json()["totp_enabled"]
    assert (await client.delete(path, headers=people.as_admin)).status_code == 204
    assert (await login(client, EMAIL, "PANEL")).status_code == 200


async def test_commands_on_the_server(
    client: httpx.AsyncClient, db: AsyncSession, make_user: MakeUser, clock: Clock
) -> None:
    text = await admin.create("prvi@example.com", "Prvi", "Admin", "064 123 4567")
    user = await db.scalar(select(User).where(User.email == "prvi@example.com"))
    assert user and user.role is Role.ADMIN and "Imam pozivnicu" in text
    with pytest.raises(SystemExit):
        await admin.create("prvi@example.com", "Prvi", "Admin", "064 123 4567")
    with pytest.raises(SystemExit, match="phone"):
        await admin.create("drugi@example.com", "Drugi", "Admin", "123")

    await make_user(Role.OPERATOR)
    with pytest.raises(SystemExit):
        await admin.reset_totp(EMAIL)
    await turn_on(client, clock)
    await admin.reset_totp(EMAIL)
    assert (await login(client, EMAIL, "PANEL")).status_code == 200
    details = [str(row) for row in await db.scalars(select(AuditLog.details))]
    assert not any(EMAIL in row for row in details)
