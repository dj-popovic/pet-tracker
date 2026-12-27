import asyncio
import re
from datetime import timedelta

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.models import AuditLog, PanelSession, PasswordResetCode, RefreshToken, Role, User
from tests.conftest import MakeUser, Outbox, bearer, login

NEW_PASSWORD = "Nova-lozinka-22"


async def refresh(client: httpx.AsyncClient, token: str) -> httpx.Response:
    return await client.post("/api/auth/refresh", json={"refresh_token": token})


# --- login -----------------------------------------------------------------


async def test_mobile_login(client: httpx.AsyncClient, make_user: MakeUser) -> None:
    await make_user(Role.OWNER, email="vlasnik@example.com")
    response = await login(client, "  Vlasnik@Example.com ")
    assert response.status_code == 200
    assert "set-cookie" not in response.headers
    body = response.json()
    assert body["user"]["role"] == "OWNER"
    headers = {"Authorization": f"Bearer {body['tokens']['access_token']}"}
    me = await client.get("/api/me", headers=headers)
    assert me.json()["email"] == "vlasnik@example.com"


async def test_wrong_password_and_unknown_email_look_the_same(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    user = await make_user()
    payload = {"password": "pogresna-lozinka", "client": "MOBILE"}
    wrong = await client.post("/api/auth/login", json={"email": user.email, **payload})
    unknown = await client.post("/api/auth/login", json={"email": "x@example.com", **payload})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


@pytest.mark.parametrize("extra", [{"is_active": False}, {"password_hash": None}])
async def test_inactive_and_invited_users_cannot_log_in(
    client: httpx.AsyncClient, make_user: MakeUser, extra: dict[str, object]
) -> None:
    user = await make_user(**extra)
    response = await login(client, user.email)
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"


async def test_deactivation_works_immediately(
    client: httpx.AsyncClient, make_user: MakeUser, db: AsyncSession
) -> None:
    user = await make_user()
    headers = await bearer(client, user.email)
    await db.execute(update(User).values(is_active=False))
    await db.commit()
    assert (await client.get("/api/me", headers=headers)).status_code == 401


async def test_login_attempts_are_limited(client: httpx.AsyncClient, make_user: MakeUser) -> None:
    user = await make_user()
    bad = {"email": user.email, "password": "pogresna-lozinka", "client": "MOBILE"}
    codes = [(await client.post("/api/auth/login", json=bad)).status_code for _ in range(6)]
    assert codes == [401] * 5 + [429]
    blocked = await login(client, user.email)
    assert blocked.status_code == 429
    assert int(blocked.headers["retry-after"]) > 0
    assert blocked.json()["code"] == "too_many_attempts"


async def test_successful_login_resets_the_limit(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    user = await make_user()
    bad = {"email": user.email, "password": "pogresna-lozinka", "client": "MOBILE"}
    for _ in range(3):
        for _ in range(4):
            await client.post("/api/auth/login", json=bad)
        assert (await login(client, user.email)).status_code == 200


async def test_logins_are_audited_without_secrets(
    client: httpx.AsyncClient, make_user: MakeUser, db: AsyncSession
) -> None:
    user = await make_user()
    await login(client, user.email)
    await client.post(
        "/api/auth/login", json={"email": user.email, "password": "tajna-x", "client": "MOBILE"}
    )
    rows = (await db.scalars(select(AuditLog).order_by(AuditLog.created_at))).all()
    assert [r.action for r in rows] == ["auth.login", "auth.login_failed"]
    assert "tajna-x" not in str([r.details for r in rows])


# --- mobile refresh tokens -------------------------------------------------


async def test_refresh_rotates(client: httpx.AsyncClient, make_user: MakeUser) -> None:
    user = await make_user()
    first = (await login(client, user.email)).json()["tokens"]
    second = await refresh(client, first["refresh_token"])
    assert second.status_code == 200
    assert second.json()["refresh_token"] != first["refresh_token"]


async def test_lost_refresh_response_does_not_log_the_phone_out(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    """The phone lost signal and never saw the new token, so it repeats the old one."""
    user = await make_user()
    first = (await login(client, user.email)).json()["tokens"]["refresh_token"]
    lost = (await refresh(client, first)).json()["refresh_token"]
    retry = await refresh(client, first)
    assert retry.status_code == 200
    assert retry.json()["refresh_token"] != lost


async def test_stolen_refresh_token_revokes_the_login(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    user = await make_user()
    first = (await login(client, user.email)).json()["tokens"]["refresh_token"]
    second = (await refresh(client, first)).json()["refresh_token"]
    third = (await refresh(client, second)).json()
    # `second` was used, so the phone surely had it: `first` can only come from a copy.
    assert (await refresh(client, first)).status_code == 401
    assert (await refresh(client, third["refresh_token"])).status_code == 401
    headers = {"Authorization": f"Bearer {third['access_token']}"}
    assert (await client.get("/api/me", headers=headers)).status_code == 401


async def test_parallel_refresh_keeps_the_login(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    user = await make_user()
    token = (await login(client, user.email)).json()["tokens"]["refresh_token"]
    results = await asyncio.gather(*(refresh(client, token) for _ in range(4)))
    assert [r.status_code for r in results] == [200] * 4
    assert (await refresh(client, results[0].json()["refresh_token"])).status_code == 200


async def test_copied_token_is_found_out_even_if_the_thief_is_first(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    user = await make_user()
    token = (await login(client, user.email)).json()["tokens"]["refresh_token"]
    thief = (await refresh(client, token)).json()["refresh_token"]
    phone = (await refresh(client, token)).json()["refresh_token"]
    thief = (await refresh(client, thief)).json()["refresh_token"]
    assert (await refresh(client, phone)).status_code == 401
    assert (await refresh(client, thief)).status_code == 401


async def test_expired_refresh_token(
    client: httpx.AsyncClient, make_user: MakeUser, db: AsyncSession
) -> None:
    user = await make_user()
    token = (await login(client, user.email)).json()["tokens"]["refresh_token"]
    await db.execute(update(RefreshToken).values(expires_at=utcnow() - timedelta(seconds=1)))
    await db.commit()
    assert (await refresh(client, token)).status_code == 401


async def test_logout_ends_only_this_phone(client: httpx.AsyncClient, make_user: MakeUser) -> None:
    user = await make_user()
    one = (await login(client, user.email)).json()["tokens"]
    two = (await login(client, user.email)).json()["tokens"]
    done = await client.post("/api/auth/logout", json={"refresh_token": one["refresh_token"]})
    assert done.status_code == 204
    headers = {"Authorization": f"Bearer {one['access_token']}"}
    assert (await client.get("/api/me", headers=headers)).status_code == 401
    assert (await refresh(client, one["refresh_token"])).status_code == 401
    assert (await refresh(client, two["refresh_token"])).status_code == 200


# --- panel cookie ----------------------------------------------------------


async def test_panel_cookie_flags(client: httpx.AsyncClient, make_user: MakeUser) -> None:
    user = await make_user(Role.OPERATOR)
    response = await login(client, user.email, "PANEL")
    assert response.status_code == 200
    assert response.json()["tokens"] is None
    session, csrf = sorted(response.headers.get_list("set-cookie"), key=lambda c: "csrf" in c)
    assert "HttpOnly" in session and "Secure" in session and "samesite=strict" in session.lower()
    assert "HttpOnly" not in csrf and "Secure" in csrf
    assert (await client.get("/api/me")).status_code == 200


async def test_owner_cannot_use_the_panel(client: httpx.AsyncClient, make_user: MakeUser) -> None:
    user = await make_user(Role.OWNER)
    response = await login(client, user.email, "PANEL")
    assert response.status_code == 403
    assert response.json()["code"] == "panel_not_allowed"
    assert "set-cookie" not in response.headers


async def test_panel_writes_need_the_csrf_header(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    user = await make_user(Role.ADMIN)
    await login(client, user.email, "PANEL")
    for headers in ({}, {"X-CSRF-Token": "pogresan"}):
        refused = await client.post("/api/auth/logout", headers=headers)
        assert refused.status_code == 403
        assert refused.json()["code"] == "csrf_failed"
    good = {"X-CSRF-Token": client.cookies["pt_csrf"]}
    assert (await client.post("/api/auth/logout", headers=good)).status_code == 204
    assert (await client.get("/api/me")).status_code == 401


async def test_panel_logout_kills_the_session_on_the_server(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    user = await make_user(Role.ADMIN)
    await login(client, user.email, "PANEL")
    stolen, csrf = client.cookies["pt_session"], client.cookies["pt_csrf"]
    await client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf})
    client.cookies.set("pt_session", stolen)
    assert (await client.get("/api/me")).status_code == 401


@pytest.mark.parametrize("column", ["expires_at", "last_used_at"])
async def test_panel_session_expires(
    client: httpx.AsyncClient, make_user: MakeUser, db: AsyncSession, column: str
) -> None:
    user = await make_user(Role.ADMIN)
    await login(client, user.email, "PANEL")
    past = utcnow() - timedelta(days=1)
    await db.execute(update(PanelSession).values({column: past}))
    await db.commit()
    assert (await client.get("/api/me")).status_code == 401


# --- password reset --------------------------------------------------------


async def request_code(client: httpx.AsyncClient, outbox: Outbox, email: str) -> str:
    response = await client.post("/api/auth/forgot-password", json={"email": email})
    assert response.status_code == 202
    match = re.search(r"\b[A-Z0-9]{4}-[A-Z0-9]{4}\b", outbox.messages[-1].body)
    assert match
    return match.group()


async def reset(client: httpx.AsyncClient, email: str, code: str) -> httpx.Response:
    return await client.post(
        "/api/auth/reset-password",
        json={"email": email, "code": code, "new_password": NEW_PASSWORD},
    )


async def test_reset_changes_password_and_ends_all_logins(
    client: httpx.AsyncClient, make_user: MakeUser, outbox: Outbox, db: AsyncSession
) -> None:
    user = await make_user(Role.ADMIN)
    phone = (await login(client, user.email)).json()["tokens"]
    await login(client, user.email, "PANEL")
    code = await request_code(client, outbox, user.email)

    stored = await db.scalar(select(PasswordResetCode.code_hash))
    assert stored and code.replace("-", "") not in stored

    # People retype codes from another screen: case, dash and spaces must not matter.
    typed = " " + code.lower().replace("-", " ") + " "
    assert (await reset(client, user.email, typed)).status_code == 204

    assert (await client.get("/api/me")).status_code == 401
    assert (await refresh(client, phone["refresh_token"])).status_code == 401
    assert (await login(client, user.email)).status_code == 401
    ok = await client.post(
        "/api/auth/login",
        json={"email": user.email, "password": NEW_PASSWORD, "client": "MOBILE"},
    )
    assert ok.status_code == 200
    assert (await reset(client, user.email, code)).status_code == 400


async def test_forgot_password_does_not_reveal_accounts(
    client: httpx.AsyncClient, make_user: MakeUser, outbox: Outbox
) -> None:
    await make_user(email="invited@example.com", password_hash=None)
    await make_user(email="off@example.com", is_active=False)
    for email in ("nobody@example.com", "invited@example.com", "off@example.com"):
        response = await client.post("/api/auth/forgot-password", json={"email": email})
        assert response.status_code == 202
    assert outbox.messages == []


async def test_new_code_replaces_the_old_one(
    client: httpx.AsyncClient, make_user: MakeUser, outbox: Outbox
) -> None:
    user = await make_user()
    old = await request_code(client, outbox, user.email)
    new = await request_code(client, outbox, user.email)
    assert (await reset(client, user.email, old)).json()["code"] == "invalid_code"
    assert (await reset(client, user.email, new)).status_code == 204


async def test_expired_or_foreign_code(
    client: httpx.AsyncClient, make_user: MakeUser, outbox: Outbox, db: AsyncSession
) -> None:
    user = await make_user()
    other = await make_user(email="other@example.com")
    code = await request_code(client, outbox, user.email)
    assert (await reset(client, other.email, code)).status_code == 400
    await db.execute(update(PasswordResetCode).values(expires_at=utcnow() - timedelta(seconds=1)))
    await db.commit()
    assert (await reset(client, user.email, code)).status_code == 400


async def test_code_guessing_is_limited(client: httpx.AsyncClient, make_user: MakeUser) -> None:
    user = await make_user()
    codes = [(await reset(client, user.email, "AAAA-AAAA")).status_code for _ in range(11)]
    assert codes == [400] * 10 + [429]


# --- shared behaviour ------------------------------------------------------


async def test_validation_error_shape_never_echoes_input(client: httpx.AsyncClient) -> None:
    response = await client.post(
        "/api/auth/reset-password",
        json={"email": "nije-email", "code": "AAAA-AAAA", "new_password": "kratka"},
    )
    assert response.status_code == 422
    body = response.json()
    assert set(body) == {"code", "message", "fields"}
    assert set(body["fields"]) == {"email", "new_password"}
    assert "kratka" not in response.text


async def test_unknown_path_uses_the_error_shape(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/nema")
    assert response.status_code == 404
    assert response.json() == {"code": "not_found", "message": "Not found", "fields": None}


async def test_email_is_unique_regardless_of_case(make_user: MakeUser) -> None:
    await make_user(email="ana@example.com")
    with pytest.raises(IntegrityError):
        await make_user(email="ANA@example.com")


@pytest.mark.parametrize("role", [Role.ADMIN, Role.OPERATOR])
async def test_staff_must_have_a_phone(make_user: MakeUser, role: Role) -> None:
    with pytest.raises(IntegrityError):
        await make_user(role, phone=None)
