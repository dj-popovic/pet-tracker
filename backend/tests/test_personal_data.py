import io
import json
import zipfile
from collections.abc import AsyncIterator
from datetime import timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.config import get_settings
from app.models import (
    Alarm,
    AlarmResolution,
    AlarmSeverity,
    AlarmStatus,
    AlarmType,
    AuditLog,
    Base,
    DataRequest,
    Device,
    DeviceAssignment,
    LostKind,
    LostReport,
    Notification,
    Pet,
    Point,
    Position,
    RefreshToken,
    User,
)
from app.services import retention, traccar_db
from tests.conftest import PASSWORD, TEST_DB_NAME, People, bearer
from tests.test_photos import upload

TRACCAR_ID = 7


@pytest.fixture
async def traccar_tables(db: AsyncSession, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[None]:
    """The columns that we use, as in Traccar 6.9.1, in the test's own database."""
    monkeypatch.setattr(traccar_db, "DATABASE", TEST_DB_NAME)
    for statement in (
        "CREATE TABLE tc_positions (id int PRIMARY KEY, deviceid int NOT NULL,"
        " servertime timestamp NOT NULL, fixtime timestamp NOT NULL)",
        "CREATE TABLE tc_events (id int PRIMARY KEY, deviceid int, eventtime timestamp NOT NULL)",
        "CREATE TABLE tc_devices (id int PRIMARY KEY, positionid int)",
    ):
        await db.execute(text(statement))
    await db.commit()
    yield
    await db.execute(text("DROP TABLE tc_positions, tc_events, tc_devices"))
    await db.commit()


async def traccar_position(db: AsyncSession, id_: int, days: float, device: int = 7) -> None:
    at = (utcnow() - timedelta(days=days)).replace(tzinfo=None)
    values = {"id": id_, "device": device, "at": at}
    await db.execute(text("INSERT INTO tc_positions VALUES (:id, :device, :at, :at)"), values)
    await db.execute(text("INSERT INTO tc_events VALUES (:id, :device, :at)"), values)
    await db.commit()


async def left_in_traccar(db: AsyncSession, table: str = "tc_positions") -> set[int]:
    return set(await db.scalars(text(f"SELECT id FROM {table}")))  # noqa: S608


async def wear(db: AsyncSession, pet: Pet, traccar_id: int = TRACCAR_ID) -> DeviceAssignment:
    device = Device(imei=str(traccar_id) * 15, model="Test", traccar_device_id=traccar_id)
    db.add(device)
    await db.flush()
    row = DeviceAssignment(
        device_id=device.id, pet_id=pet.id, assigned_at=utcnow() - timedelta(days=900)
    )
    db.add(row)
    await db.commit()
    return row


async def add_position(db: AsyncSession, worn: DeviceAssignment, days: float) -> Position:
    row = Position(
        device_id=worn.device_id,
        pet_id=worn.pet_id,
        fix_time=utcnow() - timedelta(days=days),
        received_at=utcnow(),
        location=Point(lat=45, lon=20),
        is_gps_valid=True,
    )
    db.add(row)
    await db.commit()
    return row


def alarm(pet: Pet, type_: AlarmType, opened: float, closed: float, **extra: Any) -> Alarm:
    return Alarm(
        pet_id=pet.id,
        type=type_,
        severity=AlarmSeverity.CRITICAL,
        status=AlarmStatus.RESOLVED,
        resolution=AlarmResolution.OTHER,
        opened_at=utcnow() - timedelta(days=opened),
        resolved_at=utcnow() - timedelta(days=closed),
        **extra,
    )


# --- how long data is kept -------------------------------------------------


@pytest.mark.usefixtures("traccar_tables")
async def test_old_positions_are_deleted(
    db: AsyncSession, people: People, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(retention, "BATCH", 2)
    worn = await wear(db, people.rex)
    days = (1, 89, 91, 92, 93, 120.5, 200, 300.5, 301.5, 303, 740)
    rows = {day: await add_position(db, worn, day) for day in days}
    db.add_all(
        [
            alarm(people.rex, AlarmType.PERIMETER_EXIT, 121, 120),
            # Does not say where the pet was.
            alarm(people.rex, AlarmType.LOW_BATTERY, 94, 90),
            # A collar that was silent for long: only this one position is known.
            alarm(people.rex, AlarmType.DEVICE_OFFLINE, 199, 198, trigger_position_id=rows[200].id),
            alarm(people.rex, AlarmType.COLLAR_REMOVED, 739, 738, trigger_position_id=rows[740].id),
            # Somebody else's alarm.
            alarm(people.bela, AlarmType.PERIMETER_EXIT, 95, 90),
            LostReport(
                pet_id=people.rex.id,
                kind=LostKind.LOST,
                reported_by_id=people.ana.user_id,
                reported_at=utcnow() - timedelta(days=301),
                closed_at=utcnow() - timedelta(days=300),
            ),
        ]
    )
    await db.commit()

    await retention.run()
    kept = set(await db.scalars(select(Position.id)))
    assert {day for day, row in rows.items() if row.id in kept} == {1, 89, 120.5, 200, 300.5, 301.5}
    # The alarm itself stays, without the place.
    await db.rollback()
    removed = await db.scalar(
        select(Alarm)
        .where(Alarm.type == AlarmType.COLLAR_REMOVED)
        .execution_options(populate_existing=True)
    )
    assert removed and removed.trigger_position_id is None


@pytest.mark.usefixtures("traccar_tables")
async def test_traccar_keeps_only_what_it_needs(db: AsyncSession, people: People) -> None:
    for id_, days in ((1, 1), (2, 13), (3, 15), (4, 400)):
        await traccar_position(db, id_, days)
    # The last position of a device that has been in a drawer for a year.
    await db.execute(text("INSERT INTO tc_devices VALUES (7, 1), (8, 4)"))
    await db.commit()
    await retention.run()
    assert await left_in_traccar(db) == {1, 2, 4}
    assert await left_in_traccar(db, "tc_events") == {1, 2}


@pytest.mark.usefixtures("traccar_tables")
async def test_a_login_in_use_survives(
    client: httpx.AsyncClient, db: AsyncSession, people: People
) -> None:
    # The phone was used a few minutes ago, but its first token is from last year.
    login = await client.post(
        "/api/auth/login",
        json={"email": "ana@example.com", "password": PASSWORD, "client": "MOBILE"},
    )
    first = login.json()["tokens"]["refresh_token"]
    second = (await client.post("/api/auth/refresh", json={"refresh_token": first})).json()
    used = RefreshToken.used_at.is_not(None)
    old = utcnow() - timedelta(days=300)
    await db.execute(update(RefreshToken).where(used).values(expires_at=old))
    # Nobody has used this one for long.
    nikola = RefreshToken.user_id == people.nikola.user_id
    await db.execute(update(RefreshToken).where(nikola).values(expires_at=old))
    await db.commit()
    await retention.run()
    again = await client.post("/api/auth/refresh", json={"refresh_token": second["refresh_token"]})
    assert again.status_code == 200
    left = select(func.count()).select_from(RefreshToken).where(nikola)
    assert await db.scalar(left) == 0


# --- what an owner may ask for ---------------------------------------------


async def ask(client: httpx.AsyncClient, headers: dict[str, str], password: str = PASSWORD) -> Any:
    return await client.post(
        "/api/me/deletion-request", json={"password": password}, headers=headers
    )


async def test_requests(client: httpx.AsyncClient, db: AsyncSession, people: People) -> None:
    export = await client.post("/api/me/data-export", headers=people.as_ana)
    again = await client.post("/api/me/data-export", headers=people.as_ana)
    assert export.status_code == 200
    assert export.json() == again.json()
    # A thief with the phone must not be able to do this.
    refused = await ask(client, people.as_ana, "pogresna")
    assert refused.json()["fields"] == {"password": "wrong_password"}
    assert (await ask(client, people.as_ana)).status_code == 200
    mine = (await client.get("/api/me/data-requests", headers=people.as_ana)).json()
    assert [row["kind"] for row in mine] == ["DELETION", "EXPORT"]
    assert (await client.get("/api/me/data-requests", headers=people.as_nikola)).json() == []
    # The staff has no pets here.
    for path in ("data-export", "deletion-request"):
        body = {"password": PASSWORD}
        answer = await client.post(f"/api/me/{path}", json=body, headers=people.as_operator)
        assert answer.status_code == 403

    # The admins were told, without a name that would stay behind.
    bodies = list(await db.scalars(select(Notification.body)))
    assert len(bodies) == 2
    assert not any(people.ana.user.last_name in body for body in bodies)

    listed = (await client.get("/api/data-requests", headers=people.as_admin)).json()
    assert [row["kind"] for row in listed["items"]] == ["EXPORT", "DELETION"]
    first, second = listed["items"]
    assert first["pets"] == ["Reks"]
    assert first["owner_id"] == str(people.ana.id)

    async def close(row: dict[str, Any], status: str) -> httpx.Response:
        path = f"/api/data-requests/{row['id']}/close"
        return await client.post(path, json={"status": status}, headers=people.as_admin)

    assert (await close(first, "DONE")).json()["status"] == "DONE"
    assert (await close(first, "DONE")).json()["code"] == "request_closed"
    # A deletion is not done by saying so.
    assert (await close(second, "DONE")).json()["code"] == "use_erase"
    erase = f"/api/data-requests/{first['id']}/erase"
    assert (await client.post(erase, headers=people.as_admin)).json()["code"] == "request_closed"
    assert (await close(second, "CANCELLED")).json()["status"] == "CANCELLED"
    closed = await client.get("/api/data-requests?closed=true", headers=people.as_admin)
    assert closed.json()["total"] == 2
    # After that they may ask again.
    assert (await ask(client, people.as_ana)).json()["status"] == "OPEN"


async def fill(client: httpx.AsyncClient, db: AsyncSession, people: People) -> DeviceAssignment:
    """Something of everything, for both pets."""
    result = None
    for pet, owner, headers, traccar_id in (
        (people.rex, people.ana, people.as_ana, TRACCAR_ID),
        (people.bela, people.nikola, people.as_nikola, 9),
    ):
        worn = await wear(db, pet, traccar_id)
        result = result or worn
        position = await add_position(db, worn, 1)
        base = f"/api/pets/{pet.id}"
        circle = {
            "name": "Kuća",
            "shape": "CIRCLE",
            "center": {"lat": 45, "lon": 20},
            "radius_m": 100,
        }
        calls = [
            ("PUT", f"{base}/perimeter", circle, people.as_operator),
            (
                "POST",
                f"{base}/vet-services",
                {"type": "CHECKUP", "performed_at": "2026-01-05"},
                headers,
            ),
            (
                "POST",
                f"{base}/contracts",
                {"starts_on": "2026-01-01", "status": "ACTIVE"},
                people.as_operator,
            ),
            ("PATCH", f"/api/owners/{owner.id}", {"address": "Nova 5"}, headers),
            ("POST", f"{base}/lost-report", {"kind": "LOST"}, headers),
        ]
        for method, path, body, who in calls:
            answer = await client.request(method, path, json=body, headers=who)
            assert answer.is_success, f"{path}: {answer.text}"
        db.add(alarm(pet, AlarmType.PERIMETER_EXIT, 2, 1, trigger_position_id=position.id))
        await db.commit()
    assert result
    assert (await upload(client, people, _png())).status_code == 201
    return result


def _png() -> bytes:
    from PIL import Image

    out = io.BytesIO()
    Image.new("RGB", (40, 40), "red").save(out, "PNG")
    return out.getvalue()


async def references(db: AsyncSession, ids: set[Any]) -> list[str]:
    """Every column in the database that points to one of these rows."""
    found = []
    for table in Base.metadata.sorted_tables:
        for column in table.columns:
            if column.foreign_keys or column.primary_key:
                query = select(func.count()).select_from(table).where(column.in_(ids))
                if await db.scalar(query):
                    found.append(f"{table.name}.{column.name}")
    return sorted(found)


@pytest.mark.usefixtures("traccar_tables")
async def test_export_and_deletion(
    client: httpx.AsyncClient, db: AsyncSession, people: People
) -> None:
    worn = await fill(client, db, people)
    # An old phone of the same collar, before and after Ana.
    for id_, days in ((1, 1000), (2, 5), (3, 1)):
        await traccar_position(db, id_, days)
    await traccar_position(db, 4, 1, device=9)
    await db.execute(text("INSERT INTO tc_devices VALUES (7, 3)"))
    await db.commit()
    as_ana = await bearer(client, "ana@example.com")
    request = (await ask(client, as_ana)).json()
    path = f"/api/data-requests/{request['id']}"

    copy = await client.get(f"{path}/export", headers=people.as_admin)
    assert copy.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(copy.content)) as archive:
        names = archive.namelist()
        raw = archive.read("podaci.json").decode()
        track = archive.read(next(n for n in names if n.endswith(".csv"))).decode("utf-8-sig")
    data = json.loads(raw)
    assert data["account"]["email"] == "ana@example.com"
    assert [pet["name"] for pet in data["pets"]] == ["Reks"]
    for key in ("vet_services", "contracts", "collars_worn", "perimeters", "lost_reports"):
        assert len(data[key]) == 1, key
    assert len(data["alarms"]) == 2
    assert len(track.splitlines()) == 2
    assert any(name.startswith("slike/Reks") for name in names)
    # No secrets, nothing internal and nobody else.
    for word in ("password_hash", "totp", "Interna beleška", "nikola", "Bela"):
        assert word not in raw

    # The collar is ours and must come back first.
    refused = await client.post(f"{path}/erase", headers=people.as_admin)
    assert refused.json()["code"] == "device_not_returned"
    listed = (await client.get("/api/data-requests", headers=people.as_admin)).json()
    assert listed["items"][0]["pets_with_device"] == ["Reks"]
    await db.execute(
        update(DeviceAssignment).where(DeviceAssignment.id == worn.id).values(returned_at=utcnow())
    )
    await db.commit()

    mine = {people.ana.id, people.ana.user_id, people.rex.id}
    mine |= set(await db.scalars(select(Alarm.id).where(Alarm.pet_id == people.rex.id)))
    theirs = {people.nikola.id, people.nikola.user_id, people.bela.id}
    before = await references(db, theirs)
    assert len(await references(db, mine)) > 15
    await db.commit()

    forbidden = await client.post(f"{path}/erase", headers=people.as_operator)
    assert forbidden.status_code == 403
    done = await client.post(f"{path}/erase", headers=people.as_admin)
    assert done.status_code == 204, done.text

    assert await references(db, mine) == []
    assert await references(db, theirs) == before
    assert not [p for p in get_settings().media_dir.rglob("*.jpg")]
    assert await left_in_traccar(db) == {1, 4}
    assert (await client.get("/api/me", headers=as_ana)).status_code == 401
    # What stays says that it was done, but not to whom.
    row = await db.scalar(select(DataRequest))
    assert row and row.user_id is None and row.closed_by_id
    assert "data.erased" in list(await db.scalars(select(AuditLog.action)))
    anonymous = select(AuditLog.ip).where(AuditLog.action == "data.deletion_requested")
    assert list(await db.scalars(anonymous)) == [None]
    assert await db.scalar(select(User.id).where(User.email == "ana@example.com")) is None
    again = await client.post(f"{path}/erase", headers=people.as_admin)
    assert again.json()["code"] == "request_closed"
