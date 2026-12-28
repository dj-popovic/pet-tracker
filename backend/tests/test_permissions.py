"""The table from chapter 1 of the specification, written out as data."""

import uuid

import httpx
import pytest

from app.errors import ApiError
from app.main import app
from app.models import Role
from app.services.permissions import Permission as P
from app.services.permissions import Scope, ensure_access, scope_for
from tests.conftest import MakeUser, bearer

ALL, OWN, NONE = Scope.ALL, Scope.OWN, Scope.NONE

# permission: (ADMIN, OPERATOR, OWNER)
EXPECTED = {
    P.LIVE_LOCATION_VIEW: (ALL, ALL, OWN),
    P.HISTORY_VIEW: (ALL, ALL, OWN),
    P.PERIMETER_VIEW: (ALL, ALL, OWN),
    P.PERIMETER_EDIT: (ALL, ALL, NONE),
    P.PERIMETER_PAUSE: (ALL, ALL, OWN),
    P.PET_EDIT: (ALL, ALL, OWN),
    P.RECORDS_MANAGE: (ALL, ALL, NONE),
    P.LOST_REPORT: (ALL, ALL, OWN),
    P.ALARM_HANDLE: (ALL, ALL, OWN),
    P.EQUIPMENT_VIEW: (ALL, ALL, OWN),
    P.EQUIPMENT_MANAGE: (ALL, NONE, NONE),
    P.SHIFT_VIEW: (ALL, OWN, NONE),
    P.SHIFT_MANAGE: (ALL, NONE, NONE),
    P.USER_MANAGE: (ALL, NONE, NONE),
    P.SETTINGS_MANAGE: (ALL, NONE, NONE),
    P.AUDIT_VIEW: (ALL, NONE, NONE),
}

PUBLIC_ROUTES = {
    "/health",
    # Only the oldest version of the app that still works.
    "/api/app-config",
    "/api/auth/login",
    "/api/auth/logout",
    "/api/auth/refresh",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
    "/api/invitations/accept",
    # Needs a signed link, see test_photos.py.
    "/api/photos/{photo_id}",
}


def test_every_permission_is_covered() -> None:
    assert set(EXPECTED) == set(P)


@pytest.mark.parametrize("permission", list(P))
def test_matrix(permission: P) -> None:
    actual = tuple(scope_for(r, permission) for r in (Role.ADMIN, Role.OPERATOR, Role.OWNER))
    assert actual == EXPECTED[permission]


def test_foreign_resource_looks_missing() -> None:
    me, other = uuid.uuid4(), uuid.uuid4()
    ensure_access(Role.OWNER, me, P.HISTORY_VIEW, resource_owner_id=me)
    ensure_access(Role.OPERATOR, me, P.HISTORY_VIEW, resource_owner_id=other)
    with pytest.raises(ApiError) as error:
        ensure_access(Role.OWNER, me, P.HISTORY_VIEW, resource_owner_id=other)
    assert error.value.status == 404


def test_foreign_resource_is_404_even_when_the_action_is_forbidden() -> None:
    """A 403 here would confirm that somebody else's resource exists."""
    me, other = uuid.uuid4(), uuid.uuid4()
    with pytest.raises(ApiError) as error:
        ensure_access(Role.OWNER, me, P.PERIMETER_EDIT, resource_owner_id=other)
    assert error.value.status == 404
    with pytest.raises(ApiError) as error:
        ensure_access(Role.OWNER, me, P.PERIMETER_EDIT, resource_owner_id=me)
    assert error.value.status == 403


async def test_every_route_needs_a_login_unless_listed(client: httpx.AsyncClient) -> None:
    """Calls each route in the schema, so a new route without a login check fails here."""
    open_routes = set()
    for path, operations in app.openapi()["paths"].items():
        for method in operations:
            url = path.replace("{", "").replace("}", "")
            response = await client.request(method.upper(), url)
            if response.status_code != 401:
                open_routes.add(path)
    assert open_routes == PUBLIC_ROUTES


@pytest.mark.parametrize(
    ("role", "status"), [(Role.ADMIN, 200), (Role.OPERATOR, 403), (Role.OWNER, 403)]
)
async def test_users_list(
    client: httpx.AsyncClient, make_user: MakeUser, role: Role, status: int
) -> None:
    user = await make_user(role)
    response = await client.get("/api/users", headers=await bearer(client, user.email))
    assert response.status_code == status
    if status == 403:
        assert response.json()["code"] == "forbidden"


async def test_users_list_is_paginated_and_hides_hashes(
    client: httpx.AsyncClient, make_user: MakeUser
) -> None:
    admin = await make_user(Role.ADMIN)
    for i in range(3):
        await make_user(Role.OWNER, email=f"owner{i}@example.com")
    headers = await bearer(client, admin.email)
    page = (await client.get("/api/users?limit=2&offset=2", headers=headers)).json()
    assert page["total"] == 4
    assert len(page["items"]) == 2
    assert "password_hash" not in page["items"][0]


async def test_anonymous_gets_401(client: httpx.AsyncClient) -> None:
    for path in ("/api/me", "/api/users"):
        response = await client.get(path)
        assert response.status_code == 401
        assert response.json()["code"] == "not_authenticated"
