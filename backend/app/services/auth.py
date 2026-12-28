import uuid
from dataclasses import dataclass
from datetime import timedelta

import jwt
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.config import get_settings
from app.errors import ApiError
from app.models import PanelSession, PasswordResetCode, RefreshToken, Role, User
from app.notifications.email import EmailMessage
from app.services import audit, totp
from app.services.passwords import hash_password_async, verify_password
from app.services.rate_limit import Limit, hit, reset
from app.services.secrets import keyed_hash, new_code, new_token, normalize_code

_QUARTER = timedelta(minutes=15)
_HOUR = timedelta(hours=1)
# How often `last_used_at` is written, to avoid an UPDATE on every request.
_TOUCH_EVERY = timedelta(minutes=1)


@dataclass(frozen=True)
class IssuedTokens:
    access_token: str
    refresh_token: str


async def find_user(db: AsyncSession, email: str) -> User | None:
    return await db.scalar(select(User).where(func.lower(User.email) == email.lower()))


# --- login -----------------------------------------------------------------


def needs_totp_setup(user: User) -> bool:
    """The staff may not do anything before that, except set it up."""
    return get_settings().totp_required and user.role is not Role.OWNER and not user.totp_enabled


async def check_second_step(db: AsyncSession, user: User, code: str, *, ip: str) -> None:
    """Accepts each code once. `user.totp_secret` must be set."""
    # Counted before the check, so that guessing stops also when a guess is right.
    limit = Limit("totp", str(user.id), 10, _QUARTER)
    await hit(db, limit)
    step = totp.matching_step(totp.decrypt(user.totp_secret or ""), code, utcnow())
    used = User.totp_last_step
    accepted = step is not None and await db.scalar(
        update(User)
        .where(User.id == user.id, used.is_(None) | (used < step))
        .values(totp_last_step=step)
        .returning(User.id)
    )
    if not accepted:
        audit.record(db, "auth.totp_failed", actor_id=user.id, ip=ip)
        await db.commit()
        raise ApiError(401, "totp_invalid", "Wrong code from the authenticator app")
    await reset(db, limit)


async def authenticate(
    db: AsyncSession,
    email: str,
    password: str,
    *,
    ip: str,
    panel: bool,
    totp_code: str | None = None,
) -> User:
    per_pair = Limit("login", f"{email.lower()}|{ip}", 5, _QUARTER)
    await hit(
        db,
        per_pair,
        Limit("login-ip", ip, 50, _QUARTER),
        Limit("login-email", email.lower(), 30, _QUARTER),
    )
    user = await find_user(db, email)
    password_ok = await verify_password(password, user.password_hash if user else None)
    if user is None or not password_ok or not user.is_active:
        actor_id = user.id if user else None
        audit.record(db, "auth.login_failed", actor_id=actor_id, ip=ip)
        await db.commit()
        raise ApiError(401, "invalid_credentials", "Wrong email or password")
    if panel and user.role is Role.OWNER:
        raise ApiError(403, "panel_not_allowed", "Owners use the mobile app")
    if user.totp_enabled:
        if not totp_code:
            raise ApiError(401, "totp_required", "Send the code from the authenticator app")
        await check_second_step(db, user, totp_code, ip=ip)
    elif not panel and needs_totp_setup(user):
        raise ApiError(403, "totp_setup_required", "Set up two-step login in the panel first")
    await reset(db, per_pair)
    user.last_login_at = utcnow()
    details = {"client": "PANEL" if panel else "MOBILE"}
    audit.record(db, "auth.login", actor_id=user.id, ip=ip, details=details)
    return user


# --- mobile ----------------------------------------------------------------


def _access_token(user_id: uuid.UUID, family_id: uuid.UUID) -> str:
    now = utcnow()
    claims = {
        "sub": str(user_id),
        "sid": str(family_id),
        "iat": now,
        "exp": now + get_settings().access_token_ttl,
    }
    return jwt.encode(claims, get_settings().secret_key, algorithm="HS256")


async def issue_mobile_tokens(
    db: AsyncSession, user_id: uuid.UUID, parent: RefreshToken | None = None
) -> IssuedTokens:
    token = new_token()
    row = RefreshToken(
        user_id=user_id,
        family_id=parent.family_id if parent else uuid.uuid4(),
        parent_id=parent.id if parent else None,
        token_hash=keyed_hash("refresh", token),
        expires_at=utcnow() + get_settings().refresh_token_ttl,
    )
    db.add(row)
    await db.flush()
    return IssuedTokens(_access_token(user_id, row.family_id), token)


async def _revoke_family(db: AsyncSession, family_id: uuid.UUID) -> None:
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )


async def rotate_refresh_token(db: AsyncSession, token: str, *, ip: str) -> IssuedTokens:
    """Swap a refresh token for a new one.

    A phone that loses signal before the answer arrives repeats its old token, and two requests
    may race. So one token can be exchanged several times, but only until one of the tokens it
    was exchanged for is used. After that, any other branch means that somebody has a copy, and
    the whole login is revoked.
    """
    refused = ApiError(401, "invalid_refresh_token", "Log in again")
    token_hash = keyed_hash("refresh", token)
    family_id = await db.scalar(
        select(RefreshToken.family_id).where(RefreshToken.token_hash == token_hash)
    )
    if family_id is None:
        raise refused
    # One rotation at a time per login.
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(str(family_id), 0))))
    row = await db.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_hash))
    if row is None or row.revoked_at or row.expires_at <= utcnow():
        raise refused
    user = await db.get(User, row.user_id)
    if user is None or not user.is_active:
        raise refused

    # Tokens that must still be unused: this one's children, or its siblings on first use.
    rivals_of = row.id if row.used_at else row.parent_id
    if rivals_of and await db.scalar(
        select(RefreshToken.id)
        .where(
            RefreshToken.parent_id == rivals_of,
            RefreshToken.id != row.id,
            RefreshToken.used_at.is_not(None),
        )
        .limit(1)
    ):
        await _revoke_family(db, family_id)
        audit.record(db, "auth.refresh_token_reused", actor_id=user.id, ip=ip)
        await db.commit()
        raise refused

    tokens = await issue_mobile_tokens(db, user.id, row)
    row.used_at = row.used_at or utcnow()
    await db.commit()
    return tokens


async def user_from_access_token(db: AsyncSession, token: str) -> User | None:
    try:
        claims = jwt.decode(
            token,
            get_settings().secret_key,
            algorithms=["HS256"],
            options={"require": ["sub", "sid", "exp"]},
        )
        user_id, family_id = uuid.UUID(claims["sub"]), uuid.UUID(claims["sid"])
    except (jwt.InvalidTokenError, ValueError):
        return None
    alive = (
        select(RefreshToken.id)
        .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
        .exists()
    )
    return await db.scalar(select(User).where(User.id == user_id, User.is_active, alive))


async def logout_mobile(db: AsyncSession, refresh_token: str) -> None:
    row = await db.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == keyed_hash("refresh", refresh_token))
    )
    if row and not row.revoked_at:
        await _revoke_family(db, row.family_id)
        audit.record(db, "auth.logout", actor_id=row.user_id, ip=None)
    await db.commit()


# --- panel -----------------------------------------------------------------


async def start_panel_session(db: AsyncSession, user_id: uuid.UUID) -> str:
    token = new_token()
    now = utcnow()
    db.add(
        PanelSession(
            user_id=user_id,
            token_hash=keyed_hash("panel", token),
            expires_at=now + get_settings().panel_session_ttl,
            last_used_at=now,
        )
    )
    await db.flush()
    return token


def csrf_token(session_token: str) -> str:
    return keyed_hash("csrf", session_token)


async def user_from_panel_session(
    db: AsyncSession, token: str, *, touch: bool = True
) -> User | None:
    """`touch`: this is the user's own activity, which keeps the session alive."""
    now = utcnow()
    row = (
        await db.execute(
            select(PanelSession, User)
            .join(User, User.id == PanelSession.user_id)
            .where(
                PanelSession.token_hash == keyed_hash("panel", token),
                PanelSession.revoked_at.is_(None),
                PanelSession.expires_at > now,
                PanelSession.last_used_at > now - get_settings().panel_session_idle_ttl,
                User.is_active,
                User.role != Role.OWNER,
            )
        )
    ).one_or_none()
    if row is None:
        return None
    session, user = row
    if touch and session.last_used_at < now - _TOUCH_EVERY:
        session.last_used_at = now
        await db.commit()
    return user


async def end_panel_session(db: AsyncSession, token: str) -> None:
    session = await db.scalar(
        select(PanelSession).where(PanelSession.token_hash == keyed_hash("panel", token))
    )
    if session and not session.revoked_at:
        session.revoked_at = utcnow()
        audit.record(db, "auth.logout", actor_id=session.user_id, ip=None)
    await db.commit()


# --- password reset --------------------------------------------------------


async def create_reset_email(db: AsyncSession, email: str, *, ip: str) -> EmailMessage | None:
    """Return the message to send, or None when there is no account to reset."""
    await hit(db, Limit("forgot", email.lower(), 5, _HOUR), Limit("forgot-ip", ip, 30, _HOUR))
    user = await find_user(db, email)
    # An invited user has no password yet and must accept the invitation instead.
    if user is None or not user.is_active or user.password_hash is None:
        return None
    await discard_reset_codes(db, user.id)
    code = new_code()
    ttl = get_settings().password_reset_ttl
    db.add(
        PasswordResetCode(
            user_id=user.id,
            code_hash=keyed_hash("reset", normalize_code(code)),
            expires_at=utcnow() + ttl,
        )
    )
    audit.record(db, "auth.password_reset_requested", actor_id=user.id, ip=ip)
    await db.commit()
    minutes = int(ttl.total_seconds() // 60)
    return EmailMessage(
        to=user.email,
        subject="Kod za novu lozinku",
        body=(
            f"Vaš kod za novu lozinku je {code}. Važi {minutes} minuta.\n\n"
            "Ako niste tražili promenu lozinke, zanemarite ovu poruku."
        ),
    )


async def discard_reset_codes(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(
        update(PasswordResetCode)
        .where(PasswordResetCode.user_id == user_id, PasswordResetCode.used_at.is_(None))
        .values(used_at=utcnow())
    )


async def limit_code_attempts(db: AsyncSession, name: str, email: str, ip: str) -> None:
    await hit(
        db,
        Limit(name, f"{email.lower()}|{ip}", 10, _QUARTER),
        Limit(f"{name}-ip", ip, 50, _QUARTER),
        Limit(f"{name}-email", email.lower(), 50, _QUARTER),
    )


async def reset_password(
    db: AsyncSession, email: str, code: str, new_password: str, *, ip: str
) -> None:
    await limit_code_attempts(db, "reset", email, ip)
    user = await find_user(db, email)
    row = None
    if user and user.is_active:
        row = await db.scalar(
            select(PasswordResetCode)
            .where(
                PasswordResetCode.user_id == user.id,
                PasswordResetCode.code_hash == keyed_hash("reset", normalize_code(code)),
                PasswordResetCode.used_at.is_(None),
                PasswordResetCode.expires_at > utcnow(),
            )
            .with_for_update()
        )
    if user is None or row is None:
        raise ApiError(400, "invalid_code", "The code is wrong or has expired")
    user.password_hash = await hash_password_async(new_password)
    await discard_reset_codes(db, user.id)
    await revoke_all_logins(db, user.id)
    audit.record(db, "auth.password_reset", actor_id=user.id, ip=ip)
    await db.commit()


# --- two-step login --------------------------------------------------------


async def begin_totp(db: AsyncSession, user: User, password: str, *, ip: str) -> str:
    """A new secret, which starts to count once a code made with it is confirmed.

    The password: somebody at an unlocked computer could otherwise lock the user out.
    """
    if user.totp_enabled:
        raise ApiError(409, "totp_enabled", "Two-step login is already on")
    await confirm_password(db, user, password, ip=ip)
    secret = totp.new_secret()
    user.totp_secret = totp.encrypt(secret)
    user.totp_last_step = None
    await db.commit()
    return secret


async def enable_totp(db: AsyncSession, user: User, code: str, *, ip: str) -> None:
    """Ends every login of the user: they were made without the second step."""
    if user.totp_enabled:
        raise ApiError(409, "totp_enabled", "Two-step login is already on")
    if user.totp_secret is None:
        raise ApiError(409, "totp_not_started", "Ask for a secret first")
    await check_second_step(db, user, code, ip=ip)
    user.totp_enabled_at = utcnow()
    await revoke_all_logins(db, user.id)
    audit.record(db, "auth.totp_enabled", actor_id=user.id, ip=ip)


async def remove_totp(db: AsyncSession, user: User) -> None:
    """For a lost phone."""
    user.totp_enabled_at = None
    user.totp_secret = None
    user.totp_last_step = None
    await revoke_all_logins(db, user.id)


async def confirm_password(db: AsyncSession, user: User, password: str, *, ip: str) -> None:
    """For what somebody else at the user's phone or computer must not do."""
    limit = Limit("password", str(user.id), 5, _QUARTER)
    await hit(db, limit)
    if not await verify_password(password, user.password_hash):
        audit.record(db, "auth.password_refused", actor_id=user.id, ip=ip)
        await db.commit()
        raise ApiError(
            403, "wrong_password", "Wrong password", fields={"password": "wrong_password"}
        )
    await reset(db, limit)


async def revoke_all_logins(db: AsyncSession, user_id: uuid.UUID) -> None:
    for model in (RefreshToken, PanelSession):
        await db.execute(
            update(model)
            .where(model.user_id == user_id, model.revoked_at.is_(None))
            .values(revoked_at=utcnow())
        )
