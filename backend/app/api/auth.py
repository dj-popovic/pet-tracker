from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Body, Depends, Request, Response

from app.api.deps import CSRF_COOKIE, SESSION_COOKIE, AnyUser, ClientIp, check_csrf
from app.config import get_settings
from app.db import Db
from app.errors import forbidden
from app.models import Role, User
from app.notifications.email import EmailProvider, get_email_provider
from app.schemas.auth import (
    ClientKind,
    ForgotPasswordIn,
    LoginIn,
    LoginOut,
    LogoutIn,
    PasswordIn,
    RefreshIn,
    ResetPasswordIn,
    TokensOut,
    TotpCodeIn,
    TotpSetupOut,
)
from app.schemas.users import MeOut, UserOut
from app.services import auth, totp

router = APIRouter(prefix="/api/auth", tags=["auth"])


def me_out(user: User) -> MeOut:
    return MeOut(
        **UserOut.model_validate(user).model_dump(),
        totp_enabled=user.totp_enabled,
        totp_setup_required=auth.needs_totp_setup(user),
    )


def _set_panel_cookies(response: Response, session_token: str) -> None:
    max_age = int(get_settings().panel_session_ttl.total_seconds())
    # Browsers accept Secure cookies on http://localhost, so development needs no exception.
    response.set_cookie(
        SESSION_COOKIE,
        session_token,
        max_age=max_age,
        path="/",
        secure=True,
        httponly=True,
        samesite="strict",
    )
    # Readable by the panel's own script, which returns it in a header.
    response.set_cookie(
        CSRF_COOKIE,
        auth.csrf_token(session_token),
        max_age=max_age,
        path="/",
        secure=True,
        httponly=False,
        samesite="strict",
    )


@router.post("/login")
async def login(body: LoginIn, response: Response, db: Db, ip: ClientIp) -> LoginOut:
    panel = body.client is ClientKind.PANEL
    user = await auth.authenticate(
        db, body.email, body.password, ip=ip, panel=panel, totp_code=body.totp_code
    )
    tokens = None
    if panel:
        _set_panel_cookies(response, await auth.start_panel_session(db, user.id))
    else:
        issued = await auth.issue_mobile_tokens(db, user.id)
        tokens = TokensOut(access_token=issued.access_token, refresh_token=issued.refresh_token)
    await db.commit()
    return LoginOut(user=me_out(user), tokens=tokens)


@router.post("/refresh")
async def refresh(body: RefreshIn, db: Db, ip: ClientIp) -> TokensOut:
    issued = await auth.rotate_refresh_token(db, body.refresh_token, ip=ip)
    return TokensOut(access_token=issued.access_token, refresh_token=issued.refresh_token)


@router.post("/logout", status_code=204)
async def logout(
    request: Request,
    response: Response,
    db: Db,
    body: Annotated[LogoutIn | None, Body()] = None,
) -> None:
    """Works with an expired login too, so that logging out never fails."""
    if body and body.refresh_token:
        await auth.logout_mobile(db, body.refresh_token)
        return
    session_token = request.cookies.get(SESSION_COOKIE)
    if session_token:
        check_csrf(request, session_token)
        await auth.end_panel_session(db, session_token)
        response.delete_cookie(SESSION_COOKIE, secure=True, httponly=True, samesite="strict")
        response.delete_cookie(CSRF_COOKIE, secure=True, samesite="strict")


@router.post("/forgot-password", status_code=202)
async def forgot_password(
    body: ForgotPasswordIn,
    db: Db,
    ip: ClientIp,
    background: BackgroundTasks,
    email_provider: Annotated[EmailProvider, Depends(get_email_provider)],
) -> None:
    """The answer is the same whether or not the account exists."""
    message = await auth.create_reset_email(db, body.email, ip=ip)
    if message:
        # After the response, so that its timing does not reveal the account.
        background.add_task(email_provider.send, message)


@router.post("/reset-password", status_code=204)
async def reset_password(body: ResetPasswordIn, db: Db, ip: ClientIp) -> None:
    await auth.reset_password(db, body.email, body.code, body.new_password, ip=ip)


@router.post("/totp")
async def begin_totp(body: PasswordIn, db: Db, user: AnyUser, ip: ClientIp) -> TotpSetupOut:
    """A secret for the authenticator app. Nothing changes until its first code is confirmed."""
    if user.role is Role.OWNER:
        raise forbidden()
    secret = await auth.begin_totp(db, user, body.password, ip=ip)
    return TotpSetupOut(secret=secret, qr_code=totp.qr_code(secret, user.email))


@router.post("/totp/confirm")
async def confirm_totp(
    body: TotpCodeIn, request: Request, response: Response, db: Db, user: AnyUser, ip: ClientIp
) -> MeOut:
    """Turns the two-step login on. This panel stays logged in, everything else is logged out."""
    if user.role is Role.OWNER:
        raise forbidden()
    await auth.enable_totp(db, user, body.code, ip=ip)
    if SESSION_COOKIE in request.cookies:
        _set_panel_cookies(response, await auth.start_panel_session(db, user.id))
    await db.commit()
    return me_out(user)
