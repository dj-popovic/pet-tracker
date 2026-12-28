import uuid
from collections.abc import Iterable

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.config import get_settings
from app.errors import ApiError
from app.models import Invitation, Owner, Role, ServiceContract, User
from app.notifications.email import EmailMessage
from app.schemas.users import InvitationStatus
from app.services import audit
from app.services.auth import find_user, limit_code_attempts
from app.services.passwords import hash_password_async
from app.services.secrets import keyed_hash, new_code, normalize_code


async def discard(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(
        delete(Invitation).where(Invitation.user_id == user_id, Invitation.accepted_at.is_(None))
    )


async def statuses(db: AsyncSession, users: Iterable[User]) -> dict[uuid.UUID, InvitationStatus]:
    users = list(users)
    waiting = [u.id for u in users if u.password_hash is None]
    result = {u.id: InvitationStatus.ACCEPTED for u in users}
    result |= dict.fromkeys(waiting, InvitationStatus.NOT_INVITED)
    if waiting:
        now = utcnow()
        rows = await db.execute(
            select(Invitation.user_id, Invitation.expires_at).where(Invitation.user_id.in_(waiting))
        )
        for user_id, expires_at in rows:
            alive = expires_at > now
            result[user_id] = InvitationStatus.INVITED if alive else InvitationStatus.EXPIRED
    return result


async def invite(
    db: AsyncSession, user: User, *, invited_by: User, ip: str
) -> tuple[Invitation, EmailMessage]:
    """A new invitation replaces the previous one."""
    # One at a time per user.
    await db.refresh(user, with_for_update={"key_share": True})
    if user.password_hash is not None:
        raise ApiError(409, "already_accepted", "This user already has a password")
    if not user.is_active:
        raise ApiError(409, "user_inactive", "This user is deactivated")
    await discard(db, user.id)
    code = new_code()
    ttl = get_settings().invitation_ttl
    row = Invitation(
        user_id=user.id,
        invited_by_id=invited_by.id,
        code_hash=keyed_hash("invitation", normalize_code(code)),
        expires_at=utcnow() + ttl,
    )
    db.add(row)
    details = {"user_id": str(user.id)}
    audit.record(db, "invitation.sent", actor_id=invited_by.id, ip=ip, details=details)
    await db.commit()
    where = (
        "Instalirajte aplikaciju Pet Tracker na telefon"
        if user.role is Role.OWNER
        else "Otvorite Pet Tracker panel"
    )
    return row, EmailMessage(
        to=user.email,
        subject="Pozivnica za Pet Tracker",
        body=(
            f"Zdravo {user.first_name},\n\n"
            f"{where}, izaberite „Imam pozivnicu“ i unesite ovaj email i kod {code}.\n"
            f"Kod važi {ttl.days} dana."
        ),
    )


async def accept(db: AsyncSession, email: str, code: str, password: str, *, ip: str) -> None:
    await limit_code_attempts(db, "invitation", email, ip)
    user = await find_user(db, email)
    row = None
    if user and user.is_active and user.password_hash is None:
        row = await db.scalar(
            select(Invitation)
            .where(
                Invitation.user_id == user.id,
                Invitation.code_hash == keyed_hash("invitation", normalize_code(code)),
                Invitation.accepted_at.is_(None),
                Invitation.expires_at > utcnow(),
            )
            .with_for_update()
        )
    if user is None or row is None:
        raise ApiError(400, "invalid_code", "The code is wrong or has expired")
    user.password_hash = await hash_password_async(password)
    row.accepted_at = utcnow()
    owner = select(Owner.id).where(Owner.user_id == user.id)
    await db.execute(
        update(ServiceContract)
        .where(ServiceContract.owner_id.in_(owner), ServiceContract.terms_accepted_at.is_(None))
        .values(terms_accepted_at=row.accepted_at)
    )
    audit.record(
        db, "invitation.accepted", actor_id=user.id, ip=ip, details={"terms_accepted": True}
    )
    await db.commit()
