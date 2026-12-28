"""Reporting a lost or stolen pet (chapter 6.4)."""

import asyncio
from datetime import timedelta
from typing import Any

import httpx
from sqlalchemy import select

from app.models import (
    AuditLog,
    Device,
    LostReport,
    PerimeterMode,
    Pet,
    PetPositionState,
    PetStatus,
)
from app.schemas.positions import PositionOut
from app.services import perimeter, tracking
from app.services.lost import Stop, stops
from tests.conftest import People
from tests.test_perimeter import World, act, world  # noqa: F401  (fixtures)
from tests.test_tracking import FakeTraccar, assign, fake, traccar  # noqa: F401  (fixtures)
from tests.test_walks import pause

# ruff: noqa: F811


def url(world: World, action: str = "") -> str:
    return f"/api/pets/{world.pet_id}/lost-report{action}"


async def report(world: World, *, who: str = "ana", kind: str = "LOST", **body: object) -> Any:
    headers = getattr(world.people, f"as_{who}")
    return await world.client.post(url(world), json={"kind": kind, **body}, headers=headers)


async def close(world: World, *, who: str = "ana", **body: object) -> Any:
    headers = getattr(world.people, f"as_{who}")
    return await world.client.post(url(world, "/close"), json=body, headers=headers)


async def status(world: World) -> PetStatus | None:
    query = select(Pet.status).where(Pet.id == world.pet_id)
    return await world.db.scalar(query)


async def test_reporting_a_lost_pet(world: World) -> None:
    await world.walk(0, 0)
    seen = (world.clock.time - timedelta(hours=1)).isoformat()
    response = await report(world, last_seen_at=seen, last_seen_note="Kod pijace")
    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["kind"], body["last_seen_note"]) == ("LOST", "Kod pijace")
    assert (body["reported_by"], body["closed_at"]) == ("Ana Šarić", None)
    assert await status(world) is PetStatus.LOST
    (alarm,) = await world.alarms()
    assert (alarm.type, alarm.severity) == ("PET_REPORTED_LOST", "CRITICAL")
    assert alarm.trigger_position_id is not None
    # Pressing it twice changes nothing.
    again = await report(world, kind="STOLEN")
    assert (again.status_code, again.json()) == (200, body)
    current = await world.client.get(url(world), headers=world.people.as_operator)
    assert current.json() == body
    (pet,) = (
        await world.client.get("/api/live/positions", headers=world.people.as_operator)
    ).json()["pets"]
    assert pet["status"] == "LOST"


async def test_two_reports_at_once(world: World) -> None:
    answers = await asyncio.gather(report(world), report(world, who="operator"))
    assert [answer.status_code for answer in answers] == [200, 200]
    assert len({answer.json()["id"] for answer in answers}) == 1
    assert len(await world.alarms()) == 1


async def test_a_report_ends_the_walk_and_the_other_alarms(world: World) -> None:
    await world.walk(0, 0)
    await pause(world, minutes=30)
    await world.walk(200, 200)
    await world.wait(step=30, minutes=61)
    assert (await report(world, kind="STOLEN")).status_code == 200
    state = await world.state()
    assert (state.state, state.pet_position_state) == (
        PerimeterMode.ARMED,
        PetPositionState.UNKNOWN,
    )
    assert [(row.type.value, row.status.value) for row in await world.alarms()] == [
        ("WALK_OVERDUE", "RESOLVED"),
        ("PET_REPORTED_LOST", "OPEN"),
    ]
    refused = await pause(world)
    assert (refused.status_code, refused.json()["code"]) == (409, "pet_is_lost")


async def test_an_escape_becomes_a_search(world: World) -> None:
    await world.walk(0, 200, 200)
    await report(world)
    await world.walk(300, 300, 300, 0, 0, 200, 200)
    await world.wait(minutes=5)
    rows = await world.alarms()
    assert [(row.type.value, row.status.value) for row in rows] == [
        ("PERIMETER_EXIT", "RESOLVED"),
        ("PET_REPORTED_LOST", "OPEN"),
    ]
    assert rows[0].resolution == "OTHER"
    assert "LOST_REPORTED" in await world.events()


async def test_found(world: World) -> None:
    await world.walk(0, 0)
    await report(world)
    await world.walk(300, 300)
    response = await close(world, note="Bio kod komšije")
    assert (response.status_code, response.json()["closed_at"] is not None) == (200, True)
    assert await status(world) is PetStatus.ACTIVE
    (alarm,) = await world.alarms()
    assert (alarm.status, alarm.resolution, alarm.resolution_note) == (
        "RESOLVED",
        "FOUND",
        "Bio kod komšije",
    )
    current = await world.client.get(url(world), headers=world.people.as_ana)
    assert (current.status_code, current.json()) == (200, None)
    assert (await close(world)).json()["code"] == "not_lost"
    # The usual rules again, from the beginning.
    await world.walk(300)
    assert len(await world.alarms()) == 1
    await world.walk(300)
    assert [row.type.value for row in await world.alarms()][1:] == ["PERIMETER_EXIT"]


async def test_closing_the_alarm_closes_the_report(world: World) -> None:
    await report(world)
    for wrong in ("RETURNED", "OWNER_WALK", "STOLEN"):
        response = await act(world, "resolve", {"resolution": wrong})
        assert (response.status_code, list(response.json()["fields"])) == (422, ["resolution"])
    response = await act(world, "resolve", {"resolution": "FALSE_ALARM"})
    assert (response.status_code, response.json()["status"]) == (200, "RESOLVED")
    assert await status(world) is PetStatus.ACTIVE
    row = await world.db.scalar(select(LostReport))
    assert row and row.closed_at and row.closed_by_id


async def test_reporting_and_closing_at_once(world: World) -> None:
    """Every lock is taken in the same order, so nobody waits forever."""
    await world.walk(0, 200)
    for _ in range(5):
        world.clock.advance(seconds=10)
        await asyncio.gather(report(world), world.send(200), perimeter.sweep())
        world.clock.advance(seconds=10)
        await asyncio.gather(
            close(world), act(world, "resolve", {"resolution": "FOUND"}), world.send(200)
        )
        assert await status(world) is PetStatus.ACTIVE


async def test_a_pet_without_a_perimeter_or_a_collar_can_be_lost(
    client: httpx.AsyncClient, people: People
) -> None:
    link = f"/api/pets/{people.bela.id}/lost-report"
    assert (
        await client.post(link, json={"kind": "LOST"}, headers=people.as_ana)
    ).status_code == 404
    response = await client.post(link, json={"kind": "LOST"}, headers=people.as_nikola)
    assert response.status_code == 200
    assert (await client.get(link, headers=people.as_ana)).status_code == 404
    pdf = await client.get(f"{link}/pdf", headers=people.as_operator)
    assert (pdf.status_code, pdf.content[:5]) == (200, b"%PDF-")
    done = await client.post(f"{link}/close", json={}, headers=people.as_nikola)
    assert done.status_code == 200


async def test_what_is_refused(world: World) -> None:
    future = (world.clock.time + timedelta(minutes=10)).isoformat()
    response = await report(world, last_seen_at=future)
    assert response.json()["fields"] == {"last_seen_at": "in_future"}
    pet = await world.db.get(Pet, world.pet_id)
    assert pet
    pet.status = PetStatus.INACTIVE
    await world.db.commit()
    assert (await report(world)).json()["code"] == "pet_not_active"


async def test_the_collar_sends_as_often_as_it_can(
    world: World, traccar: tracking.Traccar, fake: FakeTraccar
) -> None:
    device = await world.db.scalar(select(Device))
    assert device
    device.supports_interval_command, device.report_interval_s = True, 300
    await world.db.commit()
    pace = perimeter.Pace()
    await report(world)
    await pace.run(traccar)
    await close(world)
    await pace.run(traccar)
    assert [item["attributes"]["frequency"] for item in fake.commands] == [10, 300]


# --- the report for the police ---------------------------------------------


def test_stops() -> None:
    def at(minute: int, north_m: float, *, exact: bool = True) -> PositionOut:
        return PositionOut.model_validate(
            {
                "time": f"2026-05-04T10:{minute:02}:00Z",
                "lat": 45 + north_m / 111_195,
                "lon": 19.8,
                "accuracy_m": 5,
                "speed_kmh": 0,
                "is_gps_valid": exact,
                "source": "GPS",
            }
        )

    points = [at(0, 0), at(1, 20), at(2, 500, exact=False), at(3, 30), at(4, 200), at(5, 210)]
    found = stops(points, limit=10)
    assert [(stop.since.minute, stop.until.minute, stop.exact) for stop in found] == [
        (0, 1, True),
        (2, 2, False),
        (3, 3, True),
        (4, 5, True),
    ]
    # A long way is told in fewer, longer steps.
    way = [at(minute, 100 * minute) for minute in range(50)]
    assert len(stops(way, limit=10)) <= 10
    assert stops(way, limit=10)[-1].until == way[-1].time
    assert stops([], limit=10) == []
    assert isinstance(found[0], Stop)


async def test_the_report_as_a_document(world: World) -> None:
    await world.walk(0, 100, 200, 300)
    link = url(world, "/pdf")
    assert (await world.client.get(link, headers=world.people.as_operator)).status_code == 404
    await report(world, last_seen_note="Čuvaj se: „đačić“ šžčć")
    assert (await world.client.get(link, headers=world.people.as_ana)).status_code == 403
    assert (await world.client.get(link, headers=world.people.as_nikola)).status_code == 404
    response = await world.client.get(link, headers=world.people.as_operator)
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["cache-control"] == "no-store"
    assert response.content.startswith(b"%PDF-")
    actions = set(await world.db.scalars(select(AuditLog.action)))
    assert {"lost.reported", "lost.exported"} <= actions
