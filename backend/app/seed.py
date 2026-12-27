"""Demo accounts for development. Each run sets new passwords and prints them.

python -m app.seed [--json]
"""

import asyncio
import json
import secrets
import sys
from dataclasses import asdict, dataclass

from app.config import get_settings
from app.db import SessionLocal, engine
from app.models import Role, User
from app.services.auth import find_user, revoke_all_logins
from app.services.passwords import hash_password_async

_PEOPLE = [
    (Role.ADMIN, "admin", "Jelena", "Kovačević"),
    (Role.OPERATOR, "operater1", "Marko", "Ilić"),
    (Role.OPERATOR, "operater2", "Ivana", "Đorđević"),
    (Role.OWNER, "vlasnik1", "Ana", "Petrović"),
    (Role.OWNER, "vlasnik2", "Nikola", "Jovanović"),
    (Role.OWNER, "vlasnik3", "Milica", "Šarić"),
    (Role.OWNER, "vlasnik4", "Stefan", "Živković"),
    (Role.OWNER, "vlasnik5", "Teodora", "Čolić"),
]


@dataclass(frozen=True)
class Account:
    role: str
    email: str
    password: str


async def run() -> list[Account]:
    if get_settings().environment == "production":
        raise SystemExit("Demo accounts are not for production.")
    accounts = []
    async with SessionLocal() as db:
        for index, (role, name, first_name, last_name) in enumerate(_PEOPLE):
            email = f"{name}@example.com"
            password = secrets.token_urlsafe(12)
            user = await find_user(db, email)
            if user is None:
                user = User(
                    email=email,
                    role=role,
                    first_name=first_name,
                    last_name=last_name,
                    phone=f"+38160000000{index}",
                )
                db.add(user)
            user.password_hash = await hash_password_async(password)
            await db.flush()
            await revoke_all_logins(db, user.id)
            accounts.append(Account(role.value, email, password))
        await db.commit()
    return accounts


async def _main() -> None:
    accounts = await run()
    await engine.dispose()
    if "--json" in sys.argv:
        print(json.dumps([asdict(a) for a in accounts]))
        return
    for account in accounts:
        print(f"{account.role:<9} {account.email:<24} {account.password}")


if __name__ == "__main__":
    asyncio.run(_main())
