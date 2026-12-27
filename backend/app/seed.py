"""Demo accounts and pets for development. Each run sets new passwords and prints them.

Existing owners, pets and clinics are left as they are.

python -m app.seed [--json]
"""

import asyncio
import json
import secrets
import sys
from dataclasses import asdict, dataclass
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import local_today
from app.config import get_settings
from app.db import SessionLocal, engine
from app.models import (
    Owner,
    Pet,
    ResidenceType,
    Role,
    Sex,
    Species,
    User,
    VetClinic,
    VetService,
    VetServiceType,
)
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

_ADDRESSES = [
    "Dunavska 12",
    "Bulevar oslobođenja 88",
    "Futoška 31",
    "Temerinska 104",
    "Kej žrtava racije 4",
]

# Owner number, name, species and the rest of the data.
_PETS: list[tuple[int, str, Species, dict[str, Any]]] = [
    (1, "Reks", Species.DOG, {"breed": "Nemački ovčar", "color": "crno-smeđa", "weight_kg": 34}),
    (1, "Mica", Species.CAT, {"breed": "Domaća", "color": "siva prugasta", "weight_kg": 4.2}),
    (2, "Bela", Species.DOG, {"breed": "Labrador", "color": "žuta", "weight_kg": 28.5}),
    (3, "Luna", Species.DOG, {"breed": "Bigl", "color": "trobojna", "weight_kg": 12}),
    (3, "Garfild", Species.CAT, {"breed": "Persijska", "color": "narandžasta", "weight_kg": 6}),
    (4, "Žuća", Species.DOG, {"breed": "Mešanac", "color": "svetlosmeđa", "weight_kg": 17}),
    (5, "Bobi", Species.DOG, {"breed": "Jazavičar", "color": "crna", "weight_kg": 8.4}),
    (5, "Đina", Species.DOG, {"breed": "Koker španijel", "color": "zlatna", "weight_kg": 13}),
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
        await _add_pets(db)
        await db.commit()
    return accounts


async def _add_pets(db: AsyncSession) -> None:
    today = local_today()
    clinic = await db.scalar(select(VetClinic).where(VetClinic.name == "Veterinarska stanica Šapa"))
    if clinic is None:
        clinic = VetClinic(
            name="Veterinarska stanica Šapa",
            address="Jevrejska 20",
            city="Novi Sad",
            phone="+38121456789",
            emergency_phone="+381641111111",
        )
        db.add(clinic)

    owners: dict[int, Owner] = {}
    for number, address in enumerate(_ADDRESSES, start=1):
        user = await find_user(db, f"vlasnik{number}@example.com")
        if user is None:
            raise RuntimeError("the accounts come first")
        owner = await db.scalar(select(Owner).where(Owner.user_id == user.id))
        if owner is None:
            owner = Owner(user=user, address=address, city="Novi Sad", postal_code="21000")
            if number == 1:
                owner.backup_contact_name = "Petar Petrović"
                owner.backup_contact_phone = "+381640000001"
            db.add(owner)
        owners[number] = owner
    await db.flush()

    for index, (number, name, species, extra) in enumerate(_PETS, start=1):
        owner = owners[number]
        if await db.scalar(select(Pet.id).where(Pet.owner_id == owner.id, Pet.name == name)):
            continue
        chip = f"6880000000000{index:02}"
        if await db.scalar(select(Pet.id).where(Pet.microchip_number == chip)):
            continue
        pet = Pet(
            owner=owner,
            name=name,
            species=species,
            sex=Sex.MALE if index % 2 else Sex.FEMALE,
            birth_date=today - timedelta(days=400 * index),
            is_microchipped=True,
            microchip_number=chip,
            residence_address=f"{owner.address}, {owner.city}",
            residence_type=ResidenceType.APARTMENT,
            vet_clinic=clinic,
            # The first ones are about to expire, to show the reminder.
            rabies_vaccinated_at=today - timedelta(days=365 - 20 * index),
            rabies_valid_until=today + timedelta(days=20 * index),
            **extra,
        )
        db.add(pet)
        await db.flush()
        db.add(
            VetService(
                pet_id=pet.id,
                clinic=clinic,
                type=VetServiceType.DEWORMING,
                performed_at=today - timedelta(days=80),
                next_due_at=today + timedelta(days=10 * index),
                description="Tableta protiv parazita",
            )
        )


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
