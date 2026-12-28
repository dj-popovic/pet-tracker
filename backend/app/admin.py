"""For the person who runs the server, when the panel cannot help.

python -m app.admin create EMAIL FIRST_NAME LAST_NAME PHONE   the first admin, prints an invitation
python -m app.admin reset-totp EMAIL                          for the only admin, with a lost phone
"""

import argparse
import asyncio

from pydantic import ValidationError

from app.db import SessionLocal, engine
from app.models import Role, User
from app.schemas.users import StaffIn
from app.services import audit, invitations
from app.services.auth import find_user, remove_totp


async def create(email: str, first_name: str, last_name: str, phone: str) -> str:
    values = {"email": email, "first_name": first_name, "last_name": last_name, "phone": phone}
    try:
        body = StaffIn.model_validate(values | {"role": Role.ADMIN})
    except ValidationError as exc:
        wrong = ", ".join(str(error["loc"][0]) for error in exc.errors())
        raise SystemExit(f"Not valid: {wrong}") from None
    async with SessionLocal() as db:
        if await find_user(db, body.email):
            raise SystemExit("There is already an account with this address.")
        user = User(**body.model_dump())
        db.add(user)
        await db.flush()
        audit.record(db, "user.created", actor_id=None, ip=None, details={"user_id": str(user.id)})
        _, message = await invitations.invite(db, user, invited_by=user, ip="server")
    return message.body


async def reset_totp(email: str) -> str:
    async with SessionLocal() as db:
        user = await find_user(db, email)
        if user is None or not user.totp_enabled:
            raise SystemExit("There is no account with two-step login at this address.")
        await remove_totp(db, user)
        details = {"user_id": str(user.id)}
        audit.record(db, "user.totp_removed", actor_id=None, ip=None, details=details)
        await db.commit()
    return "Done. The panel will ask for a new setup at the next login."


async def _main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.admin")
    commands = parser.add_subparsers(dest="command", required=True)
    new = commands.add_parser("create")
    for name in ("email", "first_name", "last_name", "phone"):
        new.add_argument(name)
    commands.add_parser("reset-totp").add_argument("email")
    args = vars(parser.parse_args())
    command = {"create": create, "reset-totp": reset_totp}[args.pop("command")]
    print(await command(**args))
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(_main())
