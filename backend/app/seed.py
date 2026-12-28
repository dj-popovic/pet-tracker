"""Demo accounts, pets and collars for development. Each run sets new passwords and prints them.

What already exists is left as it is. The devices are moved by tools/simulator.

python -m app.seed [--json]
"""

import asyncio
import io
import json
import secrets
import sys
from dataclasses import asdict, dataclass
from datetime import datetime, time, timedelta
from typing import Any

from PIL import Image, ImageDraw
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import LOCAL_ZONE, local_today, utcnow
from app.config import get_settings
from app.db import SessionLocal, engine
from app.models import (
    Collar,
    CollarType,
    ContractStatus,
    Device,
    DeviceAssignment,
    DutyLevel,
    DutyShift,
    EquipmentStatus,
    Owner,
    Pet,
    PetPhoto,
    PhotoKind,
    Point,
    ResidenceType,
    Role,
    ServiceContract,
    Sex,
    Species,
    User,
    VetClinic,
    VetService,
    VetServiceType,
)
from app.services import perimeter, photos
from app.services.auth import find_user, revoke_all_logins
from app.services.passwords import hash_password_async
from app.services.traccar import TraccarError, open_traccar
from app.services.tracking import sync_devices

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

# Approximate. The same places are in tools/simulator/homes.json; a test compares them.
_ADDRESSES = [
    ("Dunavska 12", Point(lat=45.2571, lon=19.8479)),
    ("Bulevar oslobođenja 88", Point(lat=45.2466, lon=19.8336)),
    ("Futoška 31", Point(lat=45.2497, lon=19.8297)),
    ("Temerinska 104", Point(lat=45.272, lon=19.842)),
    ("Kej žrtava racije 4", Point(lat=45.2545, lon=19.853)),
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
        await db.flush()
        await _add_collars(db)
        await _add_perimeters(db)
        await _add_shifts(db)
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
            location=Point(lat=45.2527, lon=19.841),
        )
        db.add(clinic)

    owners: dict[int, Owner] = {}
    for number, (address, _) in enumerate(_ADDRESSES, start=1):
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
            residence_location=_ADDRESSES[number - 1][1],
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


DEMO_MODEL = "Simulator"
DEMO_RADIUS_M = 60


def imei(index: int) -> str:
    """The number of the demo device that the pet number `index` wears, counted from 1."""
    return f"{index:015}"


def _drawing(color: str) -> bytes:
    """Stands in for a photo of the whole animal, which tracking requires."""
    image = Image.new("RGB", (900, 900), color)
    draw = ImageDraw.Draw(image)
    draw.ellipse((270, 430, 630, 750), fill="white")
    for x, y in ((190, 330), (350, 200), (550, 200), (710, 330)):
        draw.ellipse((x - 70, y - 90, x + 70, y + 90), fill="white")
    data = io.BytesIO()
    image.save(data, "JPEG")
    return data.getvalue()


_COLORS = ("#8B5E34", "#64748B", "#CA8A04", "#7C2D12", "#C2410C", "#A16207", "#1F2937", "#B45309")


async def _add_collars(db: AsyncSession) -> None:
    now = utcnow()
    for index, (_, name, species, _) in enumerate(_PETS, start=1):
        if await db.scalar(select(Device.id).where(Device.imei == imei(index))):
            continue
        pet = await db.scalar(
            select(Pet).where(Pet.microchip_number == f"6880000000000{index:02}", Pet.name == name)
        )
        code = f"DEMO-{index:02}"
        if pet is None or await db.scalar(select(Collar.id).where(Collar.inventory_code == code)):
            continue
        worn = select(DeviceAssignment.id).where(
            DeviceAssignment.pet_id == pet.id, DeviceAssignment.returned_at.is_(None)
        )
        if await db.scalar(worn):
            continue
        if not any(photo.kind is PhotoKind.FULL_BODY for photo in pet.photos):
            key = await photos.store(_drawing(_COLORS[index - 1]))
            db.add(
                PetPhoto(
                    pet_id=pet.id,
                    storage_key=key,
                    kind=PhotoKind.FULL_BODY,
                    is_primary=not pet.photos,
                )
            )
        device = Device(
            imei=imei(index),
            model=DEMO_MODEL,
            report_interval_s=10,
            supports_tamper_alarm=True,
            status=EquipmentStatus.ASSIGNED,
        )
        cat = species is Species.CAT
        collar = Collar(
            inventory_code=code,
            type=CollarType.CAT_BREAKAWAY if cat else CollarType.CLIP_ON,
            size="S" if cat else "M",
            total_weight_g=35 if cat else 70,
            status=EquipmentStatus.ASSIGNED,
        )
        db.add_all([device, collar])
        await db.flush()
        # In the past, so that the simulator can also send older positions.
        db.add(
            DeviceAssignment(
                device_id=device.id,
                collar_id=collar.id,
                pet_id=pet.id,
                assigned_at=now - timedelta(days=30),
            )
        )
        current = select(ServiceContract.id).where(
            ServiceContract.pet_id == pet.id, ServiceContract.status != ContractStatus.ENDED
        )
        if not await db.scalar(current):
            db.add(
                ServiceContract(
                    owner_id=pet.owner_id,
                    pet_id=pet.id,
                    starts_on=local_today() - timedelta(days=30),
                )
            )


async def _add_perimeters(db: AsyncSession) -> None:
    """Circles that the simulator knows: see EDGE_M in tools/simulator/scenarios.py."""
    admin = await find_user(db, "admin@example.com")
    if admin is None:
        raise RuntimeError("the accounts come first")
    rules = await perimeter.load_rules(db)
    pets = await db.scalars(
        select(Pet).join(DeviceAssignment).join(Device).where(Device.model == DEMO_MODEL)
    )
    for pet in pets.unique().all():
        home = pet.residence_location
        if home is None or await perimeter.current(db, pet.id):
            continue
        await perimeter.draw_circle(
            db,
            pet.id,
            name="Kod kuće",
            center=home,
            radius_m=DEMO_RADIUS_M,
            buffer_m=rules.buffer_m,
            created_by=admin.id,
        )


async def _add_shifts(db: AsyncSession) -> None:
    """Days and nights for the next five days. After that the panel warns that nobody is there."""
    if await db.scalar(select(DutyShift.id).where(DutyShift.ends_at > utcnow()).limit(1)):
        return
    first, second = [await find_user(db, f"operater{n}@example.com") for n in (1, 2)]
    if first is None or second is None:
        raise RuntimeError("the accounts come first")
    # From yesterday, because the last night may still be going on.
    for day in range(-1, 5):
        date = local_today() + timedelta(days=day)
        morning = datetime.combine(date, time(8), LOCAL_ZONE)
        evening = datetime.combine(date, time(20), LOCAL_ZONE)
        next_morning = datetime.combine(date + timedelta(days=1), time(8), LOCAL_ZONE)
        for user, begin, end in ((first, morning, evening), (second, evening, next_morning)):
            db.add(
                DutyShift(user_id=user.id, starts_at=begin, ends_at=end, level=DutyLevel.PRIMARY)
            )


async def _main() -> None:
    accounts = await run()
    try:
        async with open_traccar() as traccar:
            await sync_devices(traccar)
    except TraccarError:
        print("Traccar does not answer. The worker will add the devices later.", file=sys.stderr)
    await engine.dispose()
    if "--json" in sys.argv:
        print(json.dumps([asdict(a) for a in accounts]))
        return
    for account in accounts:
        print(f"{account.role:<9} {account.email:<24} {account.password}")


if __name__ == "__main__":
    asyncio.run(_main())
