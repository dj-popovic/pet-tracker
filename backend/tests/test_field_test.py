"""The report about a trial, and the alarm that only a real collar can send."""

import random
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select

from app.clock import LOCAL_ZONE
from app.field_test import Seen, read_exits, replay, report, score
from app.models import AlarmResolution, AlarmStatus, AlarmType, Device
from app.services import alarms, tracking
from app.services.perimeter import Rules
from app.services.traccar import Traccar, TraccarPosition
from tests.conftest import People
from tests.test_perimeter import HOME, Play, World, play, world  # noqa: F401  (fixtures)
from tests.test_tracking import (  # noqa: F401  (fixtures)
    FakeTraccar,
    assign,
    fake,
    payload,
    receive,
    stored,
    traccar,
)
from tests.test_walks import pause

# ruff: noqa: F811

T = datetime(2027, 1, 10, 8, tzinfo=UTC)
LIMIT = timedelta(minutes=3)


def at(minutes: float) -> datetime:
    return T + timedelta(minutes=minutes)


def test_reading_the_log_of_exits() -> None:
    text = "# proba\n2027-01-10 08:00 08:20\n\n2027-01-10 23:50 - 00:10  # preko ponoći\n"
    first, second = read_exits(text)
    assert first[0] == datetime(2027, 1, 10, 8, tzinfo=LOCAL_ZONE)
    assert second[1] - second[0] == timedelta(minutes=20)
    for wrong in ("10.1.2027. 08:00", "2027-13-10 08:00 08:20"):
        with pytest.raises(SystemExit, match="Red 1"):
            read_exits(wrong)


def test_missed_and_false_alarms() -> None:
    exits = [(at(0), at(10)), (at(60), at(70))]
    result = score(exits, [at(2), at(8), at(30)])
    assert result.delays == [timedelta(minutes=2), None]
    assert (result.found, result.false) == (1, 1)
    assert score([], []).false == 0


def test_a_replay_follows_the_same_rules_as_the_live_perimeter() -> None:
    def way(*meters: float, quiet: bool = False) -> list[Seen]:
        return [Seen(at(n), m, 5, quiet) for n, m in enumerate(meters)]

    rules = Rules()
    assert replay(way(0, 40, 40, 40, 0, 0, 40, 40), 15, rules, LIMIT) == [at(2), at(7)]
    # The same way with a bigger tolerance, one jump, and a walk.
    assert replay(way(0, 40, 40), 40, rules, LIMIT) == []
    assert replay(way(0, 300, 0, 0), 15, rules, LIMIT) == []
    assert replay(way(0, 300, 300, quiet=True), 15, rules, LIMIT) == []
    # Silence after one place outside.
    silent = [Seen(at(0), 0, 5, False), Seen(at(1), 300, 5, False), Seen(at(20), 300, 5, False)]
    assert replay(silent, 15, rules, LIMIT) == [at(4)]


async def test_the_report(world: World, play: Play) -> None:
    begun = world.clock.time.astimezone(LOCAL_ZONE)
    await play("escape")
    line = f"{begun:%Y-%m-%d %H:%M} {begun + timedelta(minutes=20):%H:%M}"
    text = await report("000000000000001", 14, read_exits(line))
    assert "sa GPS-om 100%" in text
    assert "obično 10 s, 95% do 10 s (na panelu upisano: 10 s)" in text
    assert "Izlazak iz perimetra: 1" in text
    # The file has only minutes, so the start can be cut off.
    assert "Izlazaka 1, otkriveno 1, propušteno 0, lažnih alarma 0" in text
    assert "15 m: javljeno 1 puta, otkriveno 1 od 1, lažnih 0" in text
    with pytest.raises(SystemExit, match="Nema zadužene"):
        await report("000000000000002", 14, None)


async def test_leaving_again_while_the_alarm_is_open(world: World, play: Play) -> None:
    await play("escape")
    # It starts at home, and is out again before the alarm can close.
    second = world.clock.time.astimezone(LOCAL_ZONE)
    await play("escape")
    assert len(await world.alarms()) == 1
    line = f"{second:%Y-%m-%d %H:%M} {second + timedelta(minutes=20):%H:%M}"
    text = await report("000000000000001", 14, read_exits(line))
    # The first one is not in the file, so it counts as false.
    assert "Izlazaka 1, otkriveno 1, propušteno 0, lažnih alarma 1" in text


# --- the collar was taken off ----------------------------------------------


def test_the_recorded_message_of_a_removed_collar() -> None:
    fixture = Path(__file__).parent / "fixtures" / "traccar_6.9.1_watch.json"
    position = TraccarPosition.model_validate_json(fixture.read_text())
    assert (position.protocol, tracking.says_removed(position)) == ("watch", True)
    # It does not say how accurate the place is.
    assert (position.valid, position.accuracy) == (True, 0)


def removed(ago: float = 0, **values: object) -> object:
    attributes = {"batteryLevel": 80, "alarm": "removing"}
    where = {"latitude": HOME[0], "longitude": HOME[1]}
    return payload(ago=ago, attributes=attributes, **where, **values)


async def _removals(world: World) -> list[AlarmStatus]:
    return [row.status for row in await world.alarms() if row.type is AlarmType.COLLAR_REMOVED]


async def test_a_collar_that_was_taken_off(world: World) -> None:
    device = await world.db.scalar(select(Device))
    assert device
    await receive(world.client, removed(ago=50))
    # It was never said that this device can tell.
    assert await _removals(world) == []
    assert "piše da to ne ume" in await report(device.imei, 14, None)
    device.supports_tamper_alarm = True
    await world.db.commit()

    body = removed(ago=40)
    await receive(world.client, body)
    await receive(world.client, removed(ago=30))
    (alarm,) = [row for row in await world.alarms() if row.type is AlarmType.COLLAR_REMOVED]
    assert (alarm.severity.value, alarm.trigger_position_id is not None) == ("CRITICAL", True)

    await alarms.close(world.db, alarm, world.clock.time, AlarmResolution.OTHER)
    await world.db.commit()
    # Repeated, or still off: the same event.
    await receive(world.client, body)
    await receive(world.client, removed(ago=20))
    assert await _removals(world) == [AlarmStatus.RESOLVED]
    # Put back on, and taken off again.
    await receive(world.client, payload(ago=15, latitude=HOME[0], longitude=HOME[1]))
    await receive(world.client, removed(ago=10))
    assert sorted(await _removals(world)) == [AlarmStatus.OPEN, AlarmStatus.RESOLVED]


async def test_a_collar_taken_off_during_a_walk(world: World) -> None:
    device = await world.db.scalar(select(Device))
    assert device
    device.supports_tamper_alarm = True
    await world.db.commit()
    assert (await pause(world)).status_code == 200
    # Whoever took it off is not always the owner.
    await receive(world.client, removed())
    assert await _removals(world) == [AlarmStatus.OPEN]


async def test_a_removal_that_comes_with_an_old_place(world: World) -> None:
    device = await world.db.scalar(select(Device))
    assert device
    device.supports_tamper_alarm = True
    await world.db.commit()
    place = payload(ago=60, latitude=HOME[0], longitude=HOME[1])
    await receive(world.client, place)
    old = place["position"]["fixTime"]
    await receive(world.client, removed(fixTime=old))
    assert await _removals(world) == [AlarmStatus.OPEN]
    assert len(await stored(world.db)) == 1


# --- a device with a number of its own -------------------------------------


async def test_a_device_that_does_not_send_its_imei(
    client: httpx.AsyncClient,
    people: People,
    traccar: Traccar,
    fake: FakeTraccar,
) -> None:
    admin = people.as_admin
    body = {"imei": "861234567890123", "model": "TK911 Pro", "tracker_id": " 3456789012 "}
    created = await client.post("/api/devices", json=body, headers=admin)
    assert created.status_code == 201, created.text
    assert created.json()["tracker_id"] == "3456789012"
    assert [item["uniqueId"] for item in fake.devices] == ["3456789012"]

    # It was mistyped. Traccar keeps the device, and everything it sent.
    url = f"/api/devices/{created.json()['id']}"
    fixed = await client.patch(url, json={"tracker_id": "3456789013"}, headers=admin)
    assert fixed.status_code == 200, fixed.text
    assert (fake.devices[0]["id"], fake.devices[0]["uniqueId"]) == (1, "3456789013")
    # While Traccar did not answer. The worker does it.
    fake.down = True
    fixed = await client.patch(url, json={"tracker_id": "3456789014"}, headers=admin)
    assert fixed.status_code == 200, fixed.text
    fake.down = False
    await tracking.sync_devices(traccar)
    assert fake.devices[0]["uniqueId"] == "3456789014"

    same = body | {"imei": "861234567890124", "tracker_id": "3456789014"}
    taken = await client.post("/api/devices", json=same, headers=admin)
    assert (taken.status_code, taken.json()["code"]) == (409, "tracker_id_taken")
    short = await client.patch(url, json={"tracker_id": "12"}, headers=admin)
    assert short.status_code == 422


async def test_a_collar_without_a_place_sends_zeros(world: World) -> None:
    await receive(world.client, payload("approximate", latitude=0, longitude=0))
    assert await stored(world.db) == []


def test_the_simulator_speaks_the_protocol_of_a_real_collar() -> None:
    from simulator.scenarios import SCENARIOS, Fix, scenario_from
    from simulator.watch import commands, frame, place_message

    assert frame("3456789012", "LK,0,0,80") == b"[3G*3456789012*0009*LK,0,0,80]"
    text = place_message((45.25, 19.85), Fix(at=0, east=0, north=0, sent=0, removed=True), 0)
    assert text.startswith("AL,010170,000000,A,45.250000,N,19.850000,E,0.00,")
    assert ",00100000," in text
    # Two answers at once, the second one cut in half.
    found, rest = commands(b"[SG*3456789012*0009*UPLOAD,10][SG*3456789012*0002*C")
    assert (found, rest) == (["UPLOAD,10"], b"[SG*3456789012*0002*C")
    assert commands(rest + b"R]") == (["CR"], b"")

    fixes = SCENARIOS["collar_removed"](10, random.Random(1))  # noqa: S311
    assert sum(fix.removed for fix in fixes) == 1
    rest_of_way = scenario_from("escape", 5, 1, after=100)
    assert [fix.sent for fix in rest_of_way[:2]] == [105, 110]
