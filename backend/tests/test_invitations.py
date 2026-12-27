import re
from datetime import timedelta

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.models import AuditLog, Invitation, Role, User
from tests.conftest import PASSWORD, MakeUser, Outbox, People, bearer, login


@pytest.fixture
async def invited(make_user: MakeUser) -> User:
    return await make_user(Role.OWNER, email="nova@example.com", password_hash=None)


async def invite(client: httpx.AsyncClient, headers: dict[str, str], user: User) -> httpx.Response:
    return await client.post("/api/invitations", json={"user_id": str(user.id)}, headers=headers)


def code_in(outbox: Outbox) -> str:
    match = re.search(r"[A-Z0-9]{4}-[A-Z0-9]{4}", outbox.messages[-1].body)
    assert match
    return match[0]


async def accept(client: httpx.AsyncClient, email: str, code: str, **extra: object) -> int:
    body = {"email": email, "code": code, "password": PASSWORD, "accept_terms": True} | extra
    return (await client.post("/api/invitations/accept", json=body)).status_code


async def test_owner_accepts_and_logs_in(
    client: httpx.AsyncClient, people: People, outbox: Outbox, invited: User, db: AsyncSession
) -> None:
    sent = await invite(client, people.as_operator, invited)
    assert sent.status_code == 201, sent.text
    code = code_in(outbox)
    assert outbox.messages[-1].to == "nova@example.com"
    assert code not in sent.text
    assert (await login(client, invited.email)).status_code == 401
    # Without the terms there is no account.
    assert await accept(client, invited.email, code, accept_terms=False) == 422
    assert await accept(client, "ana@example.com", code) == 400
    assert await accept(client, "NOVA@example.com", code.lower().replace("-", " ")) == 204
    assert (await login(client, invited.email)).status_code == 200
    # Once only.
    assert await accept(client, invited.email, code, password="Druga-lozinka-1") == 400
    assert (await db.scalars(select(Invitation.accepted_at))).one() is not None
    entry = await db.scalar(select(AuditLog).where(AuditLog.action == "invitation.accepted"))
    assert entry is not None and entry.details == {"terms_accepted": True}


async def test_new_invitation_replaces_the_old_one(
    client: httpx.AsyncClient, people: People, outbox: Outbox, invited: User
) -> None:
    await invite(client, people.as_operator, invited)
    old = code_in(outbox)
    await invite(client, people.as_operator, invited)
    assert await accept(client, invited.email, old) == 400
    assert await accept(client, invited.email, code_in(outbox)) == 204
    again = await invite(client, people.as_operator, invited)
    assert again.json()["code"] == "already_accepted"


async def test_expired_invitation(
    client: httpx.AsyncClient, people: People, outbox: Outbox, invited: User, db: AsyncSession
) -> None:
    await invite(client, people.as_admin, invited)
    listed = await client.get("/api/users", params={"q": "nova@"}, headers=people.as_admin)
    assert listed.json()["items"][0]["invitation_status"] == "INVITED"
    await db.execute(update(Invitation).values(expires_at=utcnow() - timedelta(minutes=1)))
    await db.commit()
    assert await accept(client, invited.email, code_in(outbox)) == 400
    listed = await client.get("/api/users", params={"q": "nova@"}, headers=people.as_admin)
    assert listed.json()["items"][0]["invitation_status"] == "EXPIRED"


async def test_guessing_codes_is_limited(client: httpx.AsyncClient, invited: User) -> None:
    results = [await accept(client, invited.email, "AAAA-AAAA") for _ in range(11)]
    assert results == [400] * 10 + [429]


async def test_changing_the_email_cancels_the_invitation(
    client: httpx.AsyncClient, people: People, outbox: Outbox
) -> None:
    """A code sent to a mistyped address must not open the corrected account."""
    owner = {
        "email": "pogresna@example.com",
        "first_name": "Mila",
        "last_name": "Đurić",
        "phone": "0641234567",
        "address": "Futoška 5",
        "city": "Novi Sad",
    }
    created = (await client.post("/api/owners", json=owner, headers=people.as_operator)).json()
    await client.post(
        "/api/invitations", json={"user_id": created["user_id"]}, headers=people.as_operator
    )
    fixed = await client.patch(
        f"/api/owners/{created['id']}",
        json={"email": "ispravna@example.com"},
        headers=people.as_operator,
    )
    assert fixed.json()["invitation_status"] == "NOT_INVITED"
    assert await accept(client, "ispravna@example.com", code_in(outbox)) == 400


async def test_only_an_admin_invites_staff(
    client: httpx.AsyncClient, people: People, outbox: Outbox
) -> None:
    body = {
        "email": "novi.operater@example.com",
        "first_name": "Iva",
        "last_name": "Ilić",
        "phone": "0641234567",
        "role": "OPERATOR",
    }
    refused = await client.post("/api/users", json=body, headers=people.as_operator)
    assert refused.status_code == 403
    owner = await client.post("/api/users", json=body | {"role": "OWNER"}, headers=people.as_admin)
    assert owner.status_code == 422
    created = await client.post("/api/users", json=body, headers=people.as_admin)
    assert created.status_code == 201, created.text
    invitation = {"user_id": created.json()["id"]}
    by_operator = await client.post("/api/invitations", json=invitation, headers=people.as_operator)
    assert by_operator.status_code == 403
    await client.post("/api/invitations", json=invitation, headers=people.as_admin)
    assert "panel" in outbox.messages[-1].body
    assert await accept(client, body["email"], code_in(outbox)) == 204
    assert (await login(client, body["email"], "PANEL")).status_code == 200


async def test_admin_edits_users(client: httpx.AsyncClient, people: People) -> None:
    users = (await client.get("/api/users", headers=people.as_admin)).json()["items"]
    by_role = {u["role"]: u for u in users}
    admin, operator = by_role["ADMIN"], by_role["OPERATOR"]

    async def patch(user: dict[str, str], **body: object) -> httpx.Response:
        return await client.patch(f"/api/users/{user['id']}", json=body, headers=people.as_admin)

    for change in ({"is_active": False}, {"role": "OPERATOR"}):
        refused = await patch(admin, **change)
        assert (refused.status_code, refused.json()["code"]) == (409, "own_account")
    assert (await patch(admin, first_name="Nova")).json()["first_name"] == "Nova"
    assert (await patch(operator, phone=None)).status_code == 422
    assert (await patch(by_role["OWNER"], first_name="X")).json()["code"] == "edit_as_owner"

    one = f"/api/users/{operator['id']}"
    assert (await client.get(one, headers=people.as_admin)).json()["role"] == "OPERATOR"
    assert (await client.get(one, headers=people.as_operator)).status_code == 403

    # Deactivating ends the logins at once, and activating does not bring them back.
    assert (await patch(operator, is_active=False)).json()["is_active"] is False
    assert (await client.get("/api/me", headers=people.as_operator)).status_code == 401
    await patch(operator, is_active=True)
    assert (await client.get("/api/me", headers=people.as_operator)).status_code == 401
    await bearer(client, operator["email"])


async def test_deactivated_owner_loses_access(client: httpx.AsyncClient, people: People) -> None:
    url = f"/api/users/{people.ana.user_id}"
    done = await client.patch(url, json={"is_active": False}, headers=people.as_admin)
    assert done.status_code == 200
    assert (await client.get("/api/pets", headers=people.as_ana)).status_code == 401
    assert (await login(client, "ana@example.com")).status_code == 401
