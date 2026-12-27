"""Owners, pets, vets and tasks: who may do what, and the rules of the data."""

import asyncio
from datetime import timedelta

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import local_today
from app.models import AuditLog, OperatorTask, Owner, Pet, PetStatus
from tests.conftest import MakeUser, People, bearer

OWNER = {
    "email": "nova@example.com",
    "first_name": "Mila",
    "last_name": "Đurić",
    "phone": "064 123 4567",
    "address": "Futoška 5",
    "city": "Novi Sad",
}


def new_pet(owner_id: object, **extra: object) -> dict[str, object]:
    return {
        "owner_id": str(owner_id),
        "name": "Luna",
        "species": "CAT",
        "weight_kg": 4.25,
        "color": "siva",
        "is_microchipped": False,
        "residence_address": "Futoška 5, Novi Sad",
    } | extra


# --- an owner and other people's data --------------------------------------


async def test_owner_never_reaches_foreign_data(client: httpx.AsyncClient, people: People) -> None:
    """Every route with an id, so that no single one is forgotten."""
    pet, owner = f"/api/pets/{people.bela.id}", f"/api/owners/{people.nikola.id}"
    service = await client.post(
        f"{pet}/vet-services",
        json={"type": "CHECKUP", "performed_at": "2025-01-01"},
        headers=people.as_operator,
    )
    service_url = f"{pet}/vet-services/{service.json()['id']}"
    calls: list[tuple[str, str, dict[str, object]]] = [
        ("GET", owner, {}),
        ("PATCH", owner, {"json": {"city": "Beograd"}}),
        ("GET", pet, {}),
        ("PATCH", pet, {"json": {"name": "Moj"}}),
        ("PATCH", pet, {"json": {"status": "DECEASED"}}),
        ("POST", f"{pet}/photos", {"files": {"file": b"x"}}),
        ("PATCH", f"{pet}/photos/{people.bela.id}", {"json": {"is_primary": True}}),
        ("DELETE", f"{pet}/photos/{people.bela.id}", {}),
        ("GET", f"{pet}/vet-services", {}),
        (
            "POST",
            f"{pet}/vet-services",
            {"json": {"type": "CHECKUP", "performed_at": "2025-01-01"}},
        ),
        ("PATCH", service_url, {"json": {"description": "x"}}),
        ("DELETE", service_url, {}),
    ]
    for method, url, extra in calls:
        response = await client.request(method, url, headers=people.as_ana, **extra)  # type: ignore[arg-type]
        assert (response.status_code, response.json()["code"]) == (404, "not_found"), (method, url)


async def test_service_cannot_be_reached_through_own_pet(
    client: httpx.AsyncClient, people: People
) -> None:
    created = await client.post(
        f"/api/pets/{people.bela.id}/vet-services",
        json={"type": "CHECKUP", "performed_at": "2025-01-01"},
        headers=people.as_nikola,
    )
    url = f"/api/pets/{people.rex.id}/vet-services/{created.json()['id']}"
    assert (await client.delete(url, headers=people.as_ana)).status_code == 404


async def test_lists_are_filtered_for_owners(client: httpx.AsyncClient, people: People) -> None:
    pets = (await client.get("/api/pets", headers=people.as_ana)).json()
    assert [p["name"] for p in pets["items"]] == ["Reks"]
    assert pets["total"] == 1
    foreign = f"/api/pets?owner_id={people.nikola.id}"
    assert (await client.get(foreign, headers=people.as_ana)).json()["total"] == 0
    owners = (await client.get("/api/owners", headers=people.as_ana)).json()
    assert [o["email"] for o in owners["items"]] == ["ana@example.com"]
    assert (await client.get("/api/pets", headers=people.as_operator)).json()["total"] == 2


async def test_owner_cannot_do_staff_work(client: httpx.AsyncClient, people: People) -> None:
    clinic = {"name": "Vet"}
    calls: list[tuple[str, str, dict[str, object] | None]] = [
        ("POST", "/api/owners", OWNER),
        ("POST", "/api/pets", new_pet(people.ana.id)),
        ("POST", "/api/invitations", {"user_id": str(people.ana.user_id)}),
        ("POST", "/api/vet-clinics", clinic),
        ("GET", "/api/tasks", None),
        ("PATCH", f"/api/pets/{people.rex.id}", {"status": "DECEASED"}),
        ("PATCH", f"/api/owners/{people.ana.id}", {"email": "druga@example.com"}),
        ("PATCH", f"/api/owners/{people.ana.id}", {"notes": "x"}),
    ]
    for method, url, body in calls:
        response = await client.request(method, url, json=body, headers=people.as_ana)
        assert response.status_code == 403, (method, url)


async def test_owner_does_not_see_staff_notes(client: httpx.AsyncClient, people: People) -> None:
    url = f"/api/owners/{people.ana.id}"
    assert (await client.get(url, headers=people.as_ana)).json()["notes"] is None
    assert (await client.get(url, headers=people.as_operator)).json()["notes"] == "Interna beleška"
    # Saving their own data must not erase what they cannot see.
    saved = await client.patch(url, json={"city": "Beograd"}, headers=people.as_ana)
    assert saved.json()["notes"] is None
    assert (await client.get(url, headers=people.as_operator)).json()["notes"] == "Interna beleška"


# --- owners ----------------------------------------------------------------


async def test_operator_creates_an_owner(client: httpx.AsyncClient, people: People) -> None:
    response = await client.post("/api/owners", json=OWNER, headers=people.as_operator)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["phone"] == "+381641234567"
    assert body["invitation_status"] == "NOT_INVITED"
    again = await client.post(
        "/api/owners", json=OWNER | {"email": "NOVA@example.com"}, headers=people.as_operator
    )
    assert again.status_code == 409
    assert again.json()["fields"] == {"email": "email_taken"}


async def test_owner_validation_names_the_fields(client: httpx.AsyncClient, people: People) -> None:
    async def fields(**extra: object) -> dict[str, str]:
        response = await client.post("/api/owners", json=OWNER | extra, headers=people.as_operator)
        assert response.status_code == 422, response.text
        return response.json()["fields"]

    assert await fields(phone="123") == {"phone": "phone_invalid"}
    assert await fields(city="   ") == {"city": "string_too_short"}
    assert await fields(backup_contact_name="Baka") == {"backup_contact_phone": "missing"}
    assert "jmbg" in await fields(jmbg="1")


async def test_patch_changes_only_what_was_sent(client: httpx.AsyncClient, people: People) -> None:
    url = f"/api/owners/{people.ana.id}"
    contact = {"backup_contact_name": "Baka", "backup_contact_phone": "+381 21 456 789"}
    saved = (await client.patch(url, json=contact, headers=people.as_ana)).json()
    assert saved["backup_contact_phone"] == "+38121456789"
    assert saved["address"] == "Dunavska 1"
    half = await client.patch(url, json={"backup_contact_phone": ""}, headers=people.as_ana)
    assert half.json()["fields"] == {"backup_contact_phone": "missing"}
    required = await client.patch(url, json={"city": None}, headers=people.as_ana)
    assert required.status_code == 422
    assert list(required.json()["fields"]) == ["city"]


async def test_changing_the_phone_removes_its_verification(
    client: httpx.AsyncClient, people: People, db: AsyncSession
) -> None:
    people.ana.phone_verified_at = people.ana.created_at
    db.add(people.ana)
    await db.commit()
    url = f"/api/owners/{people.ana.id}"
    same = await client.patch(url, json={"phone": "0601234567"}, headers=people.as_ana)
    assert same.json()["phone_verified_at"] is not None
    new = await client.patch(url, json={"phone": "0607654321"}, headers=people.as_ana)
    assert new.json()["phone_verified_at"] is None


@pytest.mark.parametrize("query", ["saric", "Šarić ana", "ANA@example", "novi sad sar"])
async def test_owner_search(client: httpx.AsyncClient, people: People, query: str) -> None:
    found = await client.get("/api/owners", params={"q": query}, headers=people.as_operator)
    assert [o["first_name"] for o in found.json()["items"]] == ["Ana"], query


async def test_search_treats_wildcards_as_text(client: httpx.AsyncClient, people: People) -> None:
    found = await client.get("/api/owners", params={"q": "%"}, headers=people.as_operator)
    assert found.json()["total"] == 0


# --- pets ------------------------------------------------------------------


async def test_operator_creates_a_pet_and_the_owner_edits_it(
    client: httpx.AsyncClient, people: People
) -> None:
    body = new_pet(people.ana.id, is_microchipped=True, microchip_number="688000000000001")
    created = await client.post("/api/pets", json=body, headers=people.as_operator)
    assert created.status_code == 201, created.text
    url = f"/api/pets/{created.json()['id']}"
    edited = await client.patch(
        url, json={"weight_kg": 4.5, "recall_notes": "Voli sir"}, headers=people.as_ana
    )
    assert edited.status_code == 200, edited.text
    seen = (await client.get(url, headers=people.as_operator)).json()
    assert (seen["weight_kg"], seen["recall_notes"]) == (4.5, "Voli sir")
    assert seen["microchip_number"] == "688000000000001"
    assert seen["owner"]["last_name"] == "Šarić"


@pytest.mark.parametrize(
    ("extra", "fields"),
    [
        ({"is_microchipped": True}, {"microchip_number": "missing"}),
        (
            {"is_microchipped": True, "microchip_number": "123"},
            {"microchip_number": "string_pattern_mismatch"},
        ),
        ({"microchip_number": "688000000000001"}, {"microchip_number": "not_microchipped"}),
        ({"birth_date": "2999-01-01"}, {"birth_date": "in_future"}),
        ({"weight_kg": 0}, {"weight_kg": "greater_than"}),
        (
            {"birth_date": "2020-01-01", "approximate_age_months": 5},
            {"approximate_age_months": "birth_date_given"},
        ),
        (
            {"rabies_vaccinated_at": "2025-02-01", "rabies_valid_until": "2025-01-01"},
            {"rabies_valid_until": "before_start"},
        ),
        (
            {"vet_clinic_id": "00000000-0000-4000-8000-000000000000"},
            {"vet_clinic_id": "not_found"},
        ),
    ],
)
async def test_pet_rules(
    client: httpx.AsyncClient, people: People, extra: dict[str, object], fields: dict[str, str]
) -> None:
    body = new_pet(people.ana.id, **extra)
    response = await client.post("/api/pets", json=body, headers=people.as_operator)
    assert response.status_code == 422, response.text
    assert response.json()["fields"] == fields


async def test_imported_chip_is_allowed_and_chips_are_unique(
    client: httpx.AsyncClient, people: People
) -> None:
    chip = {"is_microchipped": True, "microchip_number": "191000000000001"}
    first = await client.patch(f"/api/pets/{people.rex.id}", json=chip, headers=people.as_ana)
    assert first.status_code == 200
    second = await client.patch(f"/api/pets/{people.bela.id}", json=chip, headers=people.as_nikola)
    assert second.status_code == 409
    assert second.json()["fields"] == {"microchip_number": "microchip_taken"}


async def test_approximate_age_becomes_a_date(client: httpx.AsyncClient, people: People) -> None:
    url = f"/api/pets/{people.rex.id}"
    sent = await client.patch(url, json={"approximate_age_months": 30}, headers=people.as_ana)
    today, born = local_today(), sent.json()["birth_date"]
    total = today.year * 12 + today.month - 1 - 30
    assert born == f"{total // 12}-{total % 12 + 1:02}-01"
    assert sent.json()["birth_date_is_approximate"] is True
    # Another edit leaves it alone, and a real date clears the mark.
    other = await client.patch(url, json={"breed": "Mešanac"}, headers=people.as_ana)
    assert (other.json()["birth_date"], other.json()["birth_date_is_approximate"]) == (born, True)
    exact = await client.patch(url, json={"birth_date": "2020-05-06"}, headers=people.as_ana)
    assert exact.json()["birth_date_is_approximate"] is False


async def test_lost_status_only_through_a_report(
    client: httpx.AsyncClient, people: People, db: AsyncSession
) -> None:
    url = f"/api/pets/{people.rex.id}"
    to_lost = await client.patch(url, json={"status": "LOST"}, headers=people.as_operator)
    assert to_lost.json()["fields"] == {"status": "use_lost_report"}
    people.rex.status = PetStatus.LOST
    db.add(people.rex)
    await db.commit()
    from_lost = await client.patch(url, json={"status": "ACTIVE"}, headers=people.as_operator)
    assert from_lost.json()["fields"] == {"status": "use_lost_report"}
    # The rest of the data stays editable during a search.
    other = await client.patch(url, json={"color": "smeđa"}, headers=people.as_ana)
    assert other.status_code == 200


@pytest.mark.parametrize("query", ["reks", "saric", "68800000", "reks ana"])
async def test_pet_search(client: httpx.AsyncClient, people: People, query: str) -> None:
    chip = {"is_microchipped": True, "microchip_number": "688000000000001"}
    await client.patch(f"/api/pets/{people.rex.id}", json=chip, headers=people.as_ana)
    found = await client.get("/api/pets", params={"q": query}, headers=people.as_operator)
    assert [p["name"] for p in found.json()["items"]] == ["Reks"]


async def test_audit_names_fields_but_not_values(
    client: httpx.AsyncClient, people: People, db: AsyncSession
) -> None:
    await client.patch(
        f"/api/pets/{people.rex.id}", json={"allergies": "piletina"}, headers=people.as_ana
    )
    entry = await db.scalar(select(AuditLog).where(AuditLog.action == "pet.updated"))
    assert entry is not None
    assert entry.actor_id == people.ana.user_id
    assert entry.details == {"pet_id": str(people.rex.id), "fields": ["allergies"]}


# --- tasks -----------------------------------------------------------------


async def test_address_change_opens_one_task(client: httpx.AsyncClient, people: People) -> None:
    pet = f"/api/pets/{people.rex.id}"
    for address in ("Futoška 5, Novi Sad", "Bulevar 7, Novi Sad", "Bulevar 7, Novi Sad"):
        await client.patch(pet, json={"residence_address": address}, headers=people.as_ana)
    await client.patch(pet, json={"name": "Reks II"}, headers=people.as_ana)
    await client.patch(
        f"/api/owners/{people.ana.id}", json={"address": "Nova 9"}, headers=people.as_ana
    )
    tasks = (await client.get("/api/tasks", headers=people.as_operator)).json()
    assert tasks["total"] == 1
    task = tasks["items"][0]
    assert (task["pet_name"], task["owner_name"]) == ("Reks II", "Ana Šarić")
    assert task["changes"] == [
        {"source": "PET", "old": "Dunavska 1, Novi Sad", "new": "Futoška 5, Novi Sad"},
        {"source": "PET", "old": "Futoška 5, Novi Sad", "new": "Bulevar 7, Novi Sad"},
        {"source": "OWNER", "old": "Dunavska 1, Novi Sad", "new": "Nova 9, Novi Sad"},
    ]

    url = f"/api/tasks/{task['id']}/complete"
    done = (await client.post(url, headers=people.as_operator)).json()
    assert done["completed_by"]["role"] == "OPERATOR"
    assert (await client.post(url, headers=people.as_admin)).json() == done
    assert (await client.get("/api/tasks", headers=people.as_operator)).json()["total"] == 0
    finished = await client.get("/api/tasks?completed=true", headers=people.as_operator)
    assert finished.json()["total"] == 1

    # A later move opens a new task.
    await client.patch(pet, json={"residence_address": "Treća 3"}, headers=people.as_ana)
    assert (await client.get("/api/tasks", headers=people.as_operator)).json()["total"] == 1


async def test_two_moves_at_the_same_time(
    client: httpx.AsyncClient, people: People, db: AsyncSession
) -> None:
    responses = await asyncio.gather(
        client.patch(
            f"/api/pets/{people.rex.id}",
            json={"residence_address": "Futoška 5"},
            headers=people.as_operator,
        ),
        client.patch(
            f"/api/owners/{people.ana.id}", json={"address": "Futoška 5"}, headers=people.as_ana
        ),
    )
    assert [r.status_code for r in responses] == [200, 200]
    task = (await db.scalars(select(OperatorTask))).one()
    assert len(task.details["changes"]) == 2


# --- vets ------------------------------------------------------------------


async def test_clinics(client: httpx.AsyncClient, people: People) -> None:
    body = {"name": "Veterina Šapa", "city": "Novi Sad", "phone": "021 456 789", "email": ""}
    created = await client.post("/api/vet-clinics", json=body, headers=people.as_operator)
    assert created.status_code == 201, created.text
    clinic = created.json()
    assert (clinic["phone"], clinic["email"]) == ("+38121456789", None)
    url = f"/api/vet-clinics/{clinic['id']}"
    assert (await client.get(url, headers=people.as_ana)).json() == clinic
    chosen = await client.patch(
        f"/api/pets/{people.rex.id}", json={"vet_clinic_id": clinic["id"]}, headers=people.as_ana
    )
    assert chosen.json()["vet_clinic"]["name"] == "Veterina Šapa"
    assert (await client.patch(url, json={"name": "x"}, headers=people.as_ana)).status_code == 403
    in_use = await client.delete(url, headers=people.as_operator)
    assert (in_use.status_code, in_use.json()["code"]) == (409, "clinic_in_use")
    await client.patch(
        f"/api/pets/{people.rex.id}", json={"vet_clinic_id": None}, headers=people.as_ana
    )
    assert (await client.delete(url, headers=people.as_operator)).status_code == 204
    found = await client.get("/api/vet-clinics", params={"q": "sapa"}, headers=people.as_ana)
    assert found.json()["total"] == 0


async def test_vet_services(client: httpx.AsyncClient, people: People) -> None:
    url = f"/api/pets/{people.rex.id}/vet-services"
    today = local_today()
    body = {
        "type": "VACCINATION",
        "performed_at": str(today - timedelta(days=360)),
        "next_due_at": str(today + timedelta(days=5)),
    }
    created = await client.post(url, json=body, headers=people.as_ana)
    assert created.status_code == 201, created.text
    one = f"{url}/{created.json()['id']}"
    wrong = await client.patch(
        one, json={"next_due_at": body["performed_at"]}, headers=people.as_ana
    )
    assert wrong.json()["fields"] == {"next_due_at": "before_start"}
    future = body | {"performed_at": str(today + timedelta(days=1)), "next_due_at": None}
    refused = await client.post(url, json=future, headers=people.as_ana)
    assert refused.json()["fields"] == {"performed_at": "in_future"}
    cleared = await client.patch(one, json={"next_due_at": None}, headers=people.as_operator)
    assert cleared.json()["next_due_at"] is None
    assert (await client.get(url, headers=people.as_ana)).json()["total"] == 1
    assert (await client.delete(one, headers=people.as_ana)).status_code == 204
    assert (await client.get(url, headers=people.as_ana)).json()["total"] == 0


async def test_owner_without_a_record_sees_empty_lists(
    client: httpx.AsyncClient, make_user: MakeUser, db: AsyncSession
) -> None:
    user = await make_user()
    headers = await bearer(client, user.email)
    for path in ("/api/owners", "/api/pets"):
        assert (await client.get(path, headers=headers)).json() == {"items": [], "total": 0}
    assert await db.scalar(select(Owner)) is None
    assert await db.scalar(select(Pet)) is None


async def test_only_real_iso_dates_are_accepted(client: httpx.AsyncClient, people: People) -> None:
    url = f"/api/pets/{people.rex.id}"
    for bad in ["0", 0, "1.", "31.02.2026", "2026-02-31", "2026-02-01T00:00:00"]:
        body = {"rabies_vaccinated_at": bad}
        response = await client.patch(url, json=body, headers=people.as_ana)
        assert response.status_code == 422, bad
        assert response.json()["fields"]["rabies_vaccinated_at"].startswith("date_"), bad
    response = await client.patch(
        url, json={"rabies_vaccinated_at": "2026-02-01"}, headers=people.as_ana
    )
    assert response.json()["rabies_vaccinated_at"] == "2026-02-01"
