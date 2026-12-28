from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import Depends, Request, Security
from fastapi.security import APIKeyCookie, HTTPAuthorizationCredentials, HTTPBearer

from app.db import Db
from app.errors import ApiError, forbidden, not_authenticated
from app.models import User
from app.services import auth
from app.services.permissions import Permission, Scope, scope_for
from app.services.secrets import same

SESSION_COOKIE = "pt_session"
CSRF_COOKIE = "pt_csrf"
CSRF_HEADER = "X-CSRF-Token"
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

_bearer = HTTPBearer(auto_error=False)
_cookie = APIKeyCookie(name=SESSION_COOKIE, auto_error=False)


def client_ip(request: Request) -> str:
    """The real address: uvicorn reads it from the header set by our proxy."""
    return request.client.host if request.client else "unknown"


ClientIp = Annotated[str, Depends(client_ip)]


def check_csrf(request: Request, session_token: str) -> None:
    sent = request.headers.get(CSRF_HEADER, "")
    if not same(sent, auth.csrf_token(session_token)):
        raise ApiError(403, "csrf_failed", "Missing or wrong CSRF token")


async def get_any_user(
    request: Request,
    db: Db,
    bearer: Annotated[HTTPAuthorizationCredentials | None, Security(_bearer)],
    session_token: Annotated[str | None, Security(_cookie)],
) -> User:
    """The logged-in user, from the app's bearer token or the panel's cookie."""
    user = None
    if bearer:
        user = await auth.user_from_access_token(db, bearer.credentials)
    elif session_token:
        user = await auth.user_from_panel_session(db, session_token)
        if user and request.method not in _SAFE_METHODS:
            check_csrf(request, session_token)
    if user is None:
        raise not_authenticated()
    return user


# Also staff who still have to set up the two-step login. Only for what they need for that.
AnyUser = Annotated[User, Depends(get_any_user)]


async def get_auth(user: AnyUser) -> User:
    if auth.needs_totp_setup(user):
        raise ApiError(403, "totp_setup_required", "Set up two-step login first")
    return user


CurrentUser = Annotated[User, Depends(get_auth)]


def require(permission: Permission) -> Callable[..., Awaitable[User]]:
    """For routes that need the permission over everything, not only over own resources."""

    async def _check(user: CurrentUser) -> User:
        if scope_for(user.role, permission) is not Scope.ALL:
            raise forbidden()
        return user

    return _check
