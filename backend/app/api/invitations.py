from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends

from app.api.deps import ClientIp, require
from app.db import Db
from app.errors import forbidden, not_found
from app.models import Role, User
from app.notifications.email import EmailProvider, get_email_provider
from app.schemas.users import AcceptInvitationIn, InvitationIn, InvitationOut
from app.services import invitations
from app.services.permissions import Permission, Scope, scope_for

router = APIRouter(prefix="/api/invitations", tags=["invitations"])


@router.post("", status_code=201)
async def send_invitation(
    body: InvitationIn,
    db: Db,
    ip: ClientIp,
    background: BackgroundTasks,
    actor: Annotated[User, Depends(require(Permission.RECORDS_MANAGE))],
    email_provider: Annotated[EmailProvider, Depends(get_email_provider)],
) -> InvitationOut:
    """Operators invite owners. Only an admin invites staff."""
    user = await db.get(User, body.user_id)
    if user is None:
        raise not_found()
    staff = user.role is not Role.OWNER
    if staff and scope_for(actor.role, Permission.USER_MANAGE) is not Scope.ALL:
        raise forbidden()
    invitation, message = await invitations.invite(db, user, invited_by=actor, ip=ip)
    background.add_task(email_provider.send, message)
    return InvitationOut.model_validate(invitation)


@router.post("/accept", status_code=204)
async def accept_invitation(body: AcceptInvitationIn, db: Db, ip: ClientIp) -> None:
    await invitations.accept(db, body.email, body.code, body.password, ip=ip)
