"""Positions from Traccar, live data, history and equipment (chapters 5 and 9)."""

import asyncio
import json
from collections.abc import AsyncIterator, Callable
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
import uvicorn
import websockets
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import seed, worker
from app.clock import utcnow
from app.db import SessionLocal
from app.main import app
from app.models import (
    AuditLog,
    Collar,
    CollarType,
    Device,
    DeviceAssignment,
    EquipmentStatus,
    Invitation,
    Pet,
    PetPhoto,
    PhotoKind,
    Point,
    Position,
    PositionSource,
    ServiceContract,
    WorkerHeartbeat,
)
from app.services import tracking
from app.services.auth import issue_mobile_tokens
from app.services.secrets import keyed_hash
from app.services.traccar import ForwardedPosition, Traccar, get_traccar
from tests.conftest import PASSWORD, People

# Recorded from Traccar 6.9.1 with the simulator's protocol.
PAYLOADS = json.loads((Path(__file__).parent / "fixtures" / "traccar_6.9.1.json").read_text())
FORWARD = {"Authorization": "Bearer test-traccar-forward-token"}
RECEIVE = "/internal/traccar/positions"


class FakeTraccar:
    """Traccar's API as a transport, so that our real client is used."""

    def __init__(self) -> None:
        self.devices: list[dict[str, Any]] = []
        self.positions: dict[int, list[dict[str, Any]]] = {}
        self.commands: list[dict[str, Any]] = []
        self.periods: list[tuple[datetime, datetime]] = []
        self.down = False

    def __call__(self, request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer test-traccar-api-token"
        path, body = request.url.path, json.loads(request.content or "null")
        if self.down:
            raise httpx.ConnectError("down")
        match request.method, path:
            case "GET", "/api/server":
                return httpx.Response(200, json={})
            case "GET", "/api/devices":
                return httpx.Response(200, json=self.devices)
            case "POST", "/api/devices":
                if any(item["uniqueId"] == body["uniqueId"] for item in self.devices):
                    return httpx.Response(400)
                self.devices.append({"id": len(self.devices) + 1, **body})
                return httpx.Response(200, json=self.devices[-1])
            case "GET", "/api/positions":
                query = request.url.params
                since, until = (datetime.fromisoformat(query[key]) for key in ("from", "to"))
                self.periods.append((since, until))
                return httpx.Response(200, json=self.positions.get(int(query["deviceId"]), []))
            case "POST", "/api/commands/send":
                self.commands.append(body)
                return httpx.Response(200, json=body)
            case "PUT", _:
                device = next(d for d in self.devices if d["id"] == body["id"])
                device["uniqueId"] = body["uniqueId"]
                return httpx.Response(200, json=device)
            case "DELETE", _:
                return httpx.Response(204)
        return httpx.Response(404)


@pytest.fixture
async def fake() -> FakeTraccar:
    return FakeTraccar()


@pytest.fixture
async def traccar(client: httpx.AsyncClient, fake: FakeTraccar) -> AsyncIterator[Traccar]:
    async with httpx.AsyncClient(
        base_url="http://traccar",
        transport=httpx.MockTransport(fake),
        headers={"Authorization": "Bearer test-traccar-api-token"},
    ) as http:
        result = Traccar(http)
        app.dependency_overrides[get_traccar] = lambda: result
        yield result


Assign = Callable[..., Any]


@pytest.fixture
def assign(db: AsyncSession) -> Assign:
    async def _assign(
        pet: Pet, number: int, *, since: timedelta = timedelta(days=60), **extra: object
    ) -> Device:
        values = {"imei": f"{number:015}", "model": "Test", "traccar_device_id": number}
        device = Device(**(values | {"status": EquipmentStatus.ASSIGNED} | extra))
        db.add(device)
        await db.flush()
        db.add(DeviceAssignment(device_id=device.id, pet_id=pet.id, assigned_at=utcnow() - since))
        await db.commit()
        return device

    return _assign


def payload(kind: str = "gps", *, device: int = 1, ago: float = 0, **position: object) -> Any:
    """A recorded payload, moved in time so that it is `ago` seconds old."""
    body = json.loads(json.dumps(PAYLOADS[kind]))
    moment = (utcnow() - timedelta(seconds=ago)).isoformat()
    body["device"]["id"] = body["position"]["deviceId"] = device
    times = {"fixTime": moment, "deviceTime": moment, "serverTime": utcnow().isoformat()}
    body["position"] |= times | position
    return body


async def receive(client: httpx.AsyncClient, body: object) -> None:
    response = await client.post(RECEIVE, json=body, headers=FORWARD)
    assert response.status_code == 204, response.text


async def stored(db: AsyncSession) -> list[Position]:
    query = select(Position).order_by(Position.fix_time)
    return list(await db.scalars(query, execution_options={"populate_existing": True}))


# --- receiving -------------------------------------------------------------


def test_the_recorded_payloads_can_be_read() -> None:
    parsed = {name: ForwardedPosition.model_validate(body) for name, body in PAYLOADS.items()}
    assert parsed["gps"].device.unique_id == "000000000000099"
    assert parsed["gps"].position.valid and not parsed["approximate"].position.valid


async def test_only_traccar_may_send(client: httpx.AsyncClient, people: People) -> None:
    for headers in ({}, {"Authorization": "Bearer wrong"}, people.as_admin):
        assert (await client.post(RECEIVE, json={}, headers=headers)).status_code == 401


async def test_a_position_is_stored_for_the_pet(
    client: httpx.AsyncClient, db: AsyncSession, people: People, assign: Assign
) -> None:
    device = await assign(people.rex, 1)
    await receive(client, payload(latitude=45.25, longitude=19.85, speed=2.0, accuracy=7.5))
    (row,) = await stored(db)
    assert (row.pet_id, row.device_id) == (people.rex.id, device.id)
    assert row.location == Point(lat=45.25, lon=19.85)
    # Traccar sends knots.
    assert (row.speed_kmh, row.accuracy_m) == (3.7, 7.5)
    assert (row.is_gps_valid, row.source, row.battery_percent) == (True, PositionSource.GPS, 74)
    await db.refresh(device)
    assert device.battery_percent == 74
    assert device.last_fix_at == row.fix_time
    # The database measures in meters.
    meters = await db.scalar(
        select(func.ST_Distance(Position.location, func.ST_GeogFromText("POINT(19.85 45.251)")))
    )
    assert meters == pytest.approx(111, abs=1)


async def test_repeated_position_is_stored_once(
    client: httpx.AsyncClient, db: AsyncSession, people: People, assign: Assign
) -> None:
    await assign(people.rex, 1)
    body = payload()
    await asyncio.gather(*(receive(client, body) for _ in range(5)))
    assert len(await stored(db)) == 1


async def test_a_message_without_a_new_place_only_refreshes_the_device(
    client: httpx.AsyncClient, db: AsyncSession, people: People, assign: Assign
) -> None:
    device = await assign(people.rex, 1)
    fix = payload(ago=300)
    await receive(client, fix)
    again = payload("outdated", fixTime=fix["position"]["fixTime"])
    again["position"]["attributes"]["batteryLevel"] = 61.4
    await receive(client, again)
    assert len(await stored(db)) == 1
    await db.refresh(device)
    assert device.battery_percent == 61
    assert device.last_seen_at and utcnow() - device.last_seen_at < timedelta(seconds=30)
    assert device.last_fix_at == datetime.fromisoformat(fix["position"]["fixTime"])


async def test_late_positions_go_into_the_history_and_change_nothing_else(
    client: httpx.AsyncClient, db: AsyncSession, people: People, assign: Assign
) -> None:
    device = await assign(people.rex, 1)
    await receive(client, payload(ago=0, latitude=45.1))
    newest = (await stored(db))[0].fix_time
    for ago in (600, 200, 400):
        old = payload(ago=ago, latitude=45.9)
        old["position"]["attributes"]["batteryLevel"] = 99
        await receive(client, old)
    assert len(await stored(db)) == 4
    await db.refresh(device)
    assert (device.last_fix_at, device.battery_percent) == (newest, 74)
    live = (await client.get("/api/live/positions", headers=people.as_ana)).json()
    assert live["pets"][0]["position"]["lat"] == 45.1


async def test_what_is_refused_does_not_make_traccar_repeat_it(
    client: httpx.AsyncClient, db: AsyncSession, people: People, assign: Assign
) -> None:
    await assign(people.rex, 1)
    await receive(client, payload(device=77))
    await receive(client, payload(ago=-6 * 60))
    await receive(client, payload(latitude=123.0))
    await receive(client, {"position": {"fixTime": "?"}})
    assert await stored(db) == []
    # A clock that is a little fast is fine.
    await receive(client, payload(ago=-4 * 60))
    assert len(await stored(db)) == 1


async def test_a_position_belongs_to_the_pet_that_wore_the_device_then(
    client: httpx.AsyncClient, db: AsyncSession, people: People
) -> None:
    now = utcnow()
    device = Device(imei="1" * 15, model="Test", traccar_device_id=1)
    db.add(device)
    await db.flush()
    for pet, start, end in ((people.rex, 50, 30), (people.bela, 10, None)):
        db.add(
            DeviceAssignment(
                device_id=device.id,
                pet_id=pet.id,
                assigned_at=now - timedelta(minutes=start),
                returned_at=end and now - timedelta(minutes=end),
            )
        )
    await db.commit()
    for minutes in (60, 40, 20, 5):
        await receive(client, payload(ago=minutes * 60))
    # Before the first and between the two the device was on nobody.
    assert [row.pet_id for row in await stored(db)] == [people.rex.id, people.bela.id]


async def test_an_approximate_place_never_replaces_the_gps_one(
    client: httpx.AsyncClient, db: AsyncSession, people: People, assign: Assign
) -> None:
    await assign(people.rex, 1)
    network = {"cellTowers": [{"cellId": 1}]}
    await receive(client, payload(ago=60, latitude=45.1))
    await receive(client, payload("approximate", latitude=45.3, accuracy=800, network=network))
    pet = (await client.get("/api/live/positions", headers=people.as_ana)).json()["pets"][0]
    assert (pet["position"]["lat"], pet["approximate"]["lat"]) == (45.1, 45.3)
    assert (pet["approximate"]["source"], pet["approximate"]["accuracy_m"]) == ("CELL", 800)
    # A newer GPS fix makes the approximate place pointless.
    await receive(client, payload(ago=-1, latitude=45.2))
    pet = (await client.get("/api/live/positions", headers=people.as_ana)).json()["pets"][0]
    assert (pet["position"]["lat"], pet["approximate"]) == (45.2, None)


# --- the worker ------------------------------------------------------------


async def test_worker_registers_devices_and_sees_a_silent_connected_one(
    db: AsyncSession, people: People, assign: Assign, traccar: Traccar, fake: FakeTraccar
) -> None:
    device = await assign(people.rex, 5, traccar_device_id=None)
    await tracking.sync_devices(traccar)
    await db.refresh(device)
    assert device.traccar_device_id == 1
    assert device.last_seen_at is None

    seen = utcnow() - timedelta(minutes=3)
    fake.devices[0]["lastUpdate"] = seen.isoformat()
    await tracking.sync_devices(traccar)
    await db.refresh(device)
    assert (device.last_seen_at, device.last_fix_at) == (seen, None)
    # It never goes back.
    fake.devices[0]["lastUpdate"] = (seen - timedelta(hours=1)).isoformat()
    await tracking.sync_devices(traccar)
    await db.refresh(device)
    assert device.last_seen_at == seen


async def test_registering_finds_a_device_that_traccar_already_has(
    db: AsyncSession, people: People, assign: Assign, traccar: Traccar, fake: FakeTraccar
) -> None:
    device = await assign(people.rex, 5, traccar_device_id=None)
    fake.devices.append({"id": 41, "uniqueId": device.imei})
    assert await tracking.register(db, traccar, device)
    assert device.traccar_device_id == 41


async def test_missed_positions_are_fetched_once(
    client: httpx.AsyncClient,
    db: AsyncSession,
    people: People,
    assign: Assign,
    traccar: Traccar,
    fake: FakeTraccar,
) -> None:
    await assign(people.rex, 1)
    arrived, missed = payload(ago=30), payload(ago=60)
    await receive(client, arrived)
    fake.positions[1] = [missed["position"], arrived["position"]]
    job = worker.CatchUp()
    assert await job.run(traccar) == 1
    assert await job.run(traccar) == 0
    assert len(await stored(db)) == 2


async def test_catching_up_covers_a_long_outage(
    db: AsyncSession, people: People, assign: Assign, traccar: Traccar, fake: FakeTraccar
) -> None:
    await assign(people.rex, 1)
    job = worker.CatchUp()
    await job.run(traccar)
    await job.run(traccar)
    now = utcnow()
    first, second = (now - since for since, _ in fake.periods)
    assert first == pytest.approx(timedelta(days=1), abs=timedelta(seconds=9))
    assert second == pytest.approx(timedelta(hours=1), abs=timedelta(seconds=9))
    await worker.beat(worker.CATCH_UP, now - timedelta(days=3))
    await worker.CatchUp().run(traccar)
    assert now - fake.periods[-1][0] > timedelta(days=3)
    # A failed run is not counted, so the next one covers its period too.
    fake.down = True
    before = await db.scalar(select(func.max(WorkerHeartbeat.last_beat_at)))
    with pytest.raises(httpx.HTTPError):
        await job.run(traccar)
    assert await db.scalar(select(func.max(WorkerHeartbeat.last_beat_at))) == before


# --- live and history: who may see what ------------------------------------


async def test_live_shows_an_owner_only_their_own_pets(
    client: httpx.AsyncClient, people: People, assign: Assign
) -> None:
    await assign(people.rex, 1)
    await assign(people.bela, 2)
    await receive(client, payload(device=1))
    await receive(client, payload(device=2))
    seen = {}
    for name in ("as_ana", "as_nikola", "as_operator", "as_admin"):
        response = await client.get("/api/live/positions", headers=getattr(people, name))
        seen[name] = [pet["name"] for pet in response.json()["pets"]]
    assert seen == {
        "as_ana": ["Reks"],
        "as_nikola": ["Bela"],
        "as_operator": ["Bela", "Reks"],
        "as_admin": ["Bela", "Reks"],
    }
    assert (await client.get("/api/live/positions")).status_code == 401


async def test_live_says_when_a_place_gets_old(
    client: httpx.AsyncClient, people: People, assign: Assign
) -> None:
    await assign(people.rex, 1, report_interval_s=1200)
    await receive(client, payload())
    pet = (await client.get("/api/live/positions", headers=people.as_ana)).json()["pets"][0]
    at = datetime.fromisoformat
    assert at(pet["stale_at"]) - at(pet["position"]["time"]) == timedelta(hours=1)
    offline = at(pet["device"]["offline_at"]) - at(pet["device"]["last_seen_at"])
    assert offline == timedelta(hours=1)


def period(start: timedelta, end: timedelta = timedelta()) -> dict[str, str]:
    now = utcnow()
    return {"from": (now - start).isoformat(), "to": (now - end).isoformat()}


async def test_history_and_its_limits(
    client: httpx.AsyncClient, db: AsyncSession, people: People, assign: Assign
) -> None:
    device = await assign(people.rex, 1)
    for days in (1, 29, 31):
        db.add(
            Position(
                device_id=device.id,
                pet_id=people.rex.id,
                fix_time=utcnow() - timedelta(days=days),
                received_at=utcnow(),
                location=Point(lat=45, lon=days),
                is_gps_valid=True,
            )
        )
    await db.commit()
    url = f"/api/pets/{people.rex.id}/positions"

    async def days_seen(headers: dict[str, str], params: dict[str, str]) -> list[float]:
        response = await client.get(url, params=params, headers=headers)
        assert response.status_code == 200, response.text
        return [point["lon"] for point in response.json()["points"]]

    month = period(timedelta(days=32), timedelta(days=2))
    assert await days_seen(people.as_operator, month) == [31, 29]
    # An owner sees the last 30 days.
    assert await days_seen(people.as_ana, month) == [29]
    old = period(timedelta(days=40), timedelta(days=35))
    assert await days_seen(people.as_ana, old) == []

    assert (await client.get(url, params=month, headers=people.as_nikola)).status_code == 404
    too_long = period(timedelta(days=32))
    response = await client.get(url, params=too_long, headers=people.as_operator)
    assert response.json()["fields"] == {"from": "period_too_long"}
    actions = await db.scalars(select(AuditLog.action).where(AuditLog.action == "history.viewed"))
    assert len(actions.all()) == 3


async def test_long_history_is_thinned_and_keeps_the_newest(
    client: httpx.AsyncClient,
    db: AsyncSession,
    people: People,
    assign: Assign,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("app.api.tracking.MAX_POINTS", 4)
    await assign(people.rex, 1)
    for index in range(10):
        await receive(client, payload(ago=100 - index, latitude=float(index)))
    url = f"/api/pets/{people.rex.id}/positions"
    params = period(timedelta(hours=1))
    body = (await client.get(url, params=params, headers=people.as_ana)).json()
    assert body["total"] == 10
    assert [point["lat"] for point in body["points"]] == [0, 3, 6, 9]


async def test_locate_now(
    client: httpx.AsyncClient,
    db: AsyncSession,
    people: People,
    assign: Assign,
    traccar: Traccar,
    fake: FakeTraccar,
) -> None:
    url = f"/api/pets/{people.rex.id}/locate-now"

    async def code(headers: dict[str, str]) -> tuple[int, str | None]:
        response = await client.post(url, headers=headers)
        return response.status_code, response.json()["code"] if response.content else None

    assert await code(people.as_nikola) == (404, "not_found")
    assert await code(people.as_ana) == (409, "no_device")
    device = await assign(people.rex, 1)
    assert await code(people.as_ana) == (409, "locate_not_supported")
    device.supports_interval_command = True
    await db.commit()
    fake.down = True
    assert await code(people.as_ana) == (502, "locate_failed")
    fake.down = False
    # The failed attempt does not use up the minute. The limit is per pet, not per user.
    assert (await client.post(url, headers=people.as_ana)).status_code == 202
    assert fake.commands == [{"deviceId": 1, "type": "positionSingle"}]
    assert await code(people.as_operator) == (429, "locate_too_soon")


# --- the WebSocket ---------------------------------------------------------


@pytest.fixture
async def server(client: httpx.AsyncClient) -> AsyncIterator[str]:
    """A real server: the connection, the login and Postgres notifications are all real."""
    config = uvicorn.Config(app, host="127.0.0.1", port=0, log_config=None, lifespan="off")
    running = uvicorn.Server(config)
    running.install_signal_handlers = lambda: None  # type: ignore[attr-defined]
    task = asyncio.create_task(running.serve())
    while not running.started:  # noqa: ASYNC110 - uvicorn has no event for it
        await asyncio.sleep(0.01)
    yield f"127.0.0.1:{running.servers[0].sockets[0].getsockname()[1]}"
    running.should_exit = True
    await task


def token(headers: dict[str, str]) -> str:
    return json.dumps({"access_token": headers["Authorization"].removeprefix("Bearer ")})


async def message(socket: Any, seconds: float = 5) -> Any:
    return json.loads(await asyncio.wait_for(socket.recv(), seconds))


async def test_live_messages_reach_only_those_who_may_see(
    client: httpx.AsyncClient, people: People, assign: Assign, server: str
) -> None:
    await assign(people.rex, 1)
    url = f"ws://{server}/api/ws/live"
    async with (
        websockets.connect(url) as ana,
        websockets.connect(url) as nikola,
        websockets.connect(url) as operator,
    ):
        for socket, who in (
            (ana, people.as_ana),
            (nikola, people.as_nikola),
            (operator, people.as_operator),
        ):
            await socket.send(token(who))
            assert (await message(socket))["type"] == "ready"
        await receive(client, payload(latitude=45.123))
        for socket in (ana, operator):
            sent = await message(socket)
            assert sent["type"] == "pets"
            assert [(p["name"], p["position"]["lat"]) for p in sent["pets"]] == [("Reks", 45.123)]
        with pytest.raises(TimeoutError):
            await message(nikola, 1)


async def test_live_connection_ends_with_the_login(
    client: httpx.AsyncClient, db: AsyncSession, people: People, assign: Assign, server: str
) -> None:
    await assign(people.rex, 1)
    tokens = await issue_mobile_tokens(db, people.ana.user_id)
    await db.commit()
    async with websockets.connect(f"ws://{server}/api/ws/live") as socket:
        await socket.send(json.dumps({"access_token": tokens.access_token}))
        assert (await message(socket))["type"] == "ready"
        await client.post("/api/auth/logout", json={"refresh_token": tokens.refresh_token})
        await receive(client, payload())
        with pytest.raises(websockets.ConnectionClosed) as closed:
            await message(socket)
        assert closed.value.rcvd and closed.value.rcvd.code == 4401


async def test_live_login(client: httpx.AsyncClient, people: People, server: str) -> None:
    login = {"email": "operator@example.com", "password": PASSWORD, "client": "PANEL"}
    response = await client.post("/api/auth/login", json=login)
    cookie = {"Cookie": f"pt_session={response.cookies['pt_session']}"}
    csrf = json.dumps({"csrf_token": response.cookies["pt_csrf"]})
    url = f"ws://{server}/api/ws/live"
    async with websockets.connect(url, additional_headers=cookie) as socket:
        await socket.send(csrf)
        assert (await message(socket))["type"] == "ready"
    # A page of another site has the cookie, but not the token. And the token alone is nothing.
    wrong = [
        (cookie, "{}"),
        (cookie, '{"csrf_token": "wrong"}'),
        ({}, csrf),
        ({}, '{"access_token": "wrong"}'),
        ({}, "?"),
    ]
    for headers, first in wrong:
        async with websockets.connect(url, additional_headers=headers) as socket:
            await socket.send(first)
            with pytest.raises(websockets.ConnectionClosed) as closed:
                await message(socket)
            assert closed.value.rcvd and closed.value.rcvd.code == 4401


async def test_live_tells_that_the_collar_was_taken_off(
    client: httpx.AsyncClient, people: People, assign: Assign, server: str
) -> None:
    device = await assign(people.rex, 1)
    async with websockets.connect(f"ws://{server}/api/ws/live") as socket:
        await socket.send(token(people.as_ana))
        await message(socket)
        url = f"/api/devices/{device.id}/return"
        assert (await client.post(url, json={}, headers=people.as_admin)).status_code == 200
        assert (await message(socket))["removed"] == [str(people.rex.id)]


# --- equipment and contracts -----------------------------------------------

DEVICE = {"imei": "123456789012345", "model": "GT06"}


async def test_who_may_use_the_equipment_routes(
    client: httpx.AsyncClient, people: People, traccar: Traccar
) -> None:
    created = await client.post("/api/devices", json=DEVICE, headers=people.as_admin)
    device = f"/api/devices/{created.json()['id']}"
    collar_body = {"inventory_code": "O-1", "type": "CLIP_ON"}
    created = await client.post("/api/collars", json=collar_body, headers=people.as_admin)
    collar = f"/api/collars/{created.json()['id']}"
    reads = ["/api/devices", device, f"{device}/assignments", "/api/collars", collar]
    writes = [
        ("POST", "/api/devices", DEVICE),
        ("PATCH", device, {"model": "X"}),
        ("POST", f"{device}/assign", {"pet_id": str(people.rex.id)}),
        ("POST", f"{device}/return", {}),
        ("DELETE", device, None),
        ("POST", "/api/collars", collar_body),
        ("PATCH", collar, {"size": "M"}),
        ("DELETE", collar, None),
    ]
    for url in reads:
        assert (await client.get(url, headers=people.as_operator)).status_code == 200, url
        assert (await client.get(url, headers=people.as_ana)).status_code == 403, url
    for who in (people.as_operator, people.as_ana):
        for method, url, body in writes:
            response = await client.request(method, url, json=body, headers=who)
            assert response.status_code == 403, (method, url)
    contracts = f"/api/pets/{people.rex.id}/contracts"
    assert (await client.get(contracts, headers=people.as_ana)).status_code == 403


async def test_device_survives_traccar_being_down(
    client: httpx.AsyncClient, people: People, traccar: Traccar, fake: FakeTraccar
) -> None:
    fake.down = True
    created = await client.post("/api/devices", json=DEVICE, headers=people.as_admin)
    assert (created.status_code, created.json()["is_registered"]) == (201, False)
    fake.down = False
    await tracking.sync_devices(traccar)
    url = f"/api/devices/{created.json()['id']}"
    assert (await client.get(url, headers=people.as_admin)).json()["is_registered"]


async def test_handing_out_and_taking_back(
    client: httpx.AsyncClient, db: AsyncSession, people: People, traccar: Traccar
) -> None:
    admin = people.as_admin
    device = (await client.post("/api/devices", json=DEVICE, headers=admin)).json()
    again = await client.post("/api/devices", json=DEVICE, headers=admin)
    assert (again.status_code, again.json()["fields"]) == (409, {"imei": "imei_taken"})
    collar = Collar(inventory_code="O-1", type=CollarType.WATERPROOF)
    db.add(collar)
    await db.commit()
    url = f"/api/devices/{device['id']}"
    body = {"pet_id": str(people.rex.id), "collar_id": str(collar.id), "condition_out": "nova"}

    async def assign() -> tuple[int, str | None]:
        response = await client.post(f"{url}/assign", json=body, headers=admin)
        return response.status_code, response.json().get("code")

    assert await assign() == (409, "full_body_photo_required")
    db.add(PetPhoto(pet_id=people.rex.id, storage_key="x", kind=PhotoKind.FULL_BODY))
    await db.commit()
    assert await assign() == (201, None)
    assert await assign() == (409, "device_not_available")
    second = await client.post("/api/devices", json=DEVICE | {"imei": "9" * 15}, headers=admin)
    other = f"/api/devices/{second.json()['id']}/assign"
    response = await client.post(other, json={"pet_id": str(people.rex.id)}, headers=admin)
    assert response.json()["code"] == "pet_has_device"

    # While it is worn, the status changes only by taking it back.
    patched = await client.patch(url, json={"status": "RETIRED"}, headers=admin)
    assert patched.json()["fields"] == {"status": "use_assignment"}
    # The one that nobody wears is also there.
    everything = (await client.get("/api/devices", headers=admin)).json()
    assert everything["total"] == len(everything["items"]) == 2
    listed = await client.get("/api/devices", params={"q": "reks saric"}, headers=admin)
    assert [item["assignment"]["pet_name"] for item in listed.json()["items"]] == ["Reks"]
    for pet, total in ((people.rex, 1), (people.bela, 0)):
        worn = await client.get("/api/devices", params={"pet_id": str(pet.id)}, headers=admin)
        assert worn.json()["total"] == total

    returned = await client.post(
        f"{url}/return", json={"status": "IN_SERVICE", "condition_in": "ogrebana"}, headers=admin
    )
    assert (returned.json()["status"], returned.json()["assignment"]) == ("IN_SERVICE", None)
    await db.refresh(collar)
    assert collar.status is EquipmentStatus.IN_SERVICE
    history = (await client.get(f"{url}/assignments", headers=admin)).json()["items"]
    assert [(row["condition_out"], row["condition_in"]) for row in history] == [
        ("nova", "ogrebana")
    ]
    # Used equipment stays in the records.
    assert (await client.delete(url, headers=admin)).json()["code"] == "device_in_use"
    response = await client.delete(f"/api/devices/{second.json()['id']}", headers=admin)
    assert response.status_code == 204


async def test_two_devices_cannot_go_to_the_same_pet_at_once(
    client: httpx.AsyncClient, db: AsyncSession, people: People
) -> None:
    db.add(PetPhoto(pet_id=people.rex.id, storage_key="x", kind=PhotoKind.FULL_BODY))
    devices = [Device(imei=str(n) * 15, model="Test") for n in (1, 2, 3)]
    db.add_all(devices)
    await db.commit()
    body = {"pet_id": str(people.rex.id)}
    responses = await asyncio.gather(
        *(
            client.post(f"/api/devices/{d.id}/assign", json=body, headers=people.as_admin)
            for d in devices
        )
    )
    assert sorted(r.status_code for r in responses) == [201, 409, 409]


async def test_contracts(client: httpx.AsyncClient, db: AsyncSession, people: People) -> None:
    url = f"/api/pets/{people.rex.id}/contracts"
    who = people.as_operator
    wrong = {"starts_on": "2026-02-01", "ends_on": "2026-01-01"}
    response = await client.post(url, json=wrong, headers=who)
    assert response.json()["fields"] == {"ends_on": "before_start"}
    first = await client.post(url, json={"starts_on": "2026-02-01"}, headers=who)
    assert (first.status_code, first.json()["terms_accepted_at"]) == (201, None)
    response = await client.post(url, json={"starts_on": "2026-03-01"}, headers=who)
    assert response.json()["code"] == "contract_exists"
    one = f"{url}/{first.json()['id']}"
    response = await client.patch(one, json={"status": "ENDED"}, headers=who)
    assert response.json()["fields"] == {"ends_on": "missing"}
    ended = {"status": "ENDED", "ends_on": "2026-03-01"}
    assert (await client.patch(one, json=ended, headers=who)).status_code == 200
    second = await client.post(url, json={"starts_on": "2026-03-02"}, headers=who)
    assert second.status_code == 201
    foreign = f"/api/pets/{people.bela.id}/contracts/{first.json()['id']}"
    assert (await client.patch(foreign, json=ended, headers=who)).status_code == 404


async def test_accepting_the_invitation_dates_the_terms_in_the_contract(
    client: httpx.AsyncClient, db: AsyncSession, people: People
) -> None:
    people.ana.user.password_hash = None
    db.add_all(
        [
            ServiceContract(
                owner_id=people.ana.id, pet_id=people.rex.id, starts_on=utcnow().date()
            ),
            Invitation(
                user_id=people.ana.user_id,
                invited_by_id=people.nikola.user_id,
                code_hash=keyed_hash("invitation", "ABCDEFGH"),
                expires_at=utcnow() + timedelta(days=1),
            ),
        ]
    )
    await db.commit()
    body = {
        "email": people.ana.user.email,
        "code": "ABCD-EFGH",
        "password": "Duga-lozinka-1",
        "accept_terms": True,
    }
    assert (await client.post("/api/invitations/accept", json=body)).status_code == 204
    url = f"/api/pets/{people.rex.id}/contracts"
    contracts = (await client.get(url, headers=people.as_operator)).json()["items"]
    assert contracts[0]["terms_accepted_at"]


async def test_the_places_of_a_pet_and_a_clinic(client: httpx.AsyncClient, people: People) -> None:
    url = f"/api/pets/{people.rex.id}"
    place = {"lat": 45.2571234, "lon": 19.8479}
    body = {"residence_location": place}
    saved = await client.patch(url, json=body, headers=people.as_operator)
    assert saved.json()["residence_location"] == {"lat": 45.257123, "lon": 19.8479}
    renamed = await client.patch(url, json={"name": "Rex"}, headers=people.as_operator)
    assert renamed.json()["residence_location"]["lat"] == 45.257123
    wrong = {"residence_location": {"lat": 95, "lon": 0}}
    assert (await client.patch(url, json=wrong, headers=people.as_operator)).status_code == 422
    clinic = await client.post(
        "/api/vet-clinics", json={"name": "Šapa", "location": place}, headers=people.as_operator
    )
    assert clinic.json()["location"]["lon"] == 19.8479


# --- demo data -------------------------------------------------------------


async def test_the_simulator_knows_where_the_demo_pets_live(db: AsyncSession) -> None:
    await seed.run()
    path = Path(__file__).parents[2] / "tools" / "simulator" / "homes.json"
    rows = await db.execute(
        select(Device.imei, Pet.residence_location)
        .join(DeviceAssignment, DeviceAssignment.device_id == Device.id)
        .join(Pet, Pet.id == DeviceAssignment.pet_id)
    )
    places = {imei: [place.lat, place.lon] for imei, place in rows}
    assert places == json.loads(path.read_text())
    async with SessionLocal() as other:
        assert await other.scalar(select(func.count()).select_from(PetPhoto)) == 8
