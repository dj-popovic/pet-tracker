from datetime import timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import worker
from app.clock import utcnow
from app.main import app
from app.models import AppSetting, AuditLog, Notification, User, WorkerHeartbeat
from app.services import audit, watchdog
from app.services.escalation import load_times
from app.services.perimeter import load_rules
from app.services.traccar import get_traccar
from tests.conftest import Clock, People
from tests.test_system import Traccar

SETTINGS = "/api/settings"


def by_name(response: httpx.Response) -> dict[str, Any]:
    assert response.status_code == 200, response.text
    return {row["name"]: row for row in response.json()}


async def test_only_an_admin(client: httpx.AsyncClient, people: People) -> None:
    for path in (SETTINGS, "/api/system", "/api/audit-log", "/api/data-requests"):
        for headers in (people.as_ana, people.as_operator):
            assert (await client.get(path, headers=headers)).status_code == 403


async def test_settings(client: httpx.AsyncClient, db: AsyncSession, people: People) -> None:
    async def change(body: dict[str, Any]) -> httpx.Response:
        return await client.patch(SETTINGS, json=body, headers=people.as_admin)

    first = by_name(await client.get(SETTINGS, headers=people.as_admin))
    assert first["perimeter.suspect_minutes"] == {
        "name": "perimeter.suspect_minutes",
        "value": 3,
        "default": 3,
        "minimum": None,
        "maximum": 60,
    }
    # The apps rely on it, so it is not offered.
    assert "perimeter.max_pause_hours" not in first

    changed = by_name(
        await change({"perimeter.suspect_minutes": 4, "escalation.owner_call_minutes": 1.5})
    )
    assert changed["perimeter.suspect_minutes"]["value"] == 4
    assert (await load_rules(db)).suspect_minutes == 4
    assert (await load_times(db)).owner_call_minutes == 1.5
    entry = await db.scalar(select(AuditLog).where(AuditLog.action == "settings.updated"))
    assert (
        entry
        and {"name": "perimeter.suspect_minutes", "from": 3, "to": 4}
        in (entry.details or {})["changes"]
    )

    # Back to the default: no row is left behind.
    await change({"perimeter.suspect_minutes": 3, "escalation.owner_call_minutes": 2})
    assert await db.scalar(select(func.count()).select_from(AppSetting)) == 0


@pytest.mark.parametrize(
    ("name", "value", "code"),
    [
        ("perimeter.suspect_minutes", 0, "out_of_range"),
        ("perimeter.buffer_m", 101, "out_of_range"),
        ("perimeter.buffer_m", "mnogo", "float_parsing"),
        ("retention.position_days", 6, "out_of_range"),
        ("retention.position_days", None, "int_type"),
        ("app.min_version", "1.2", "version_invalid"),
        # The dispatcher would be called before the owner.
        ("escalation.duty_call_minutes", 1, "before_previous"),
    ],
)
async def test_wrong_settings(
    client: httpx.AsyncClient, db: AsyncSession, people: People, name: str, value: Any, code: str
) -> None:
    body = {"perimeter.close_after_minutes": 11, name: value}
    refused = await client.patch(SETTINGS, json=body, headers=people.as_admin)
    assert (refused.status_code, refused.json()["fields"]) == (422, {name: code})
    # All or nothing.
    assert await db.scalar(select(func.count()).select_from(AppSetting)) == 0


async def test_unknown_settings_are_refused(client: httpx.AsyncClient, people: People) -> None:
    for name in ("perimeter.max_pause_hours", "secret_key"):
        refused = await client.patch(SETTINGS, json={name: 1}, headers=people.as_admin)
        assert refused.status_code == 422


async def test_oldest_app_version(client: httpx.AsyncClient, people: People) -> None:
    assert (await client.get("/api/app-config")).json() == {"min_version": "0.0.0"}
    await client.patch(SETTINGS, json={"app.min_version": "1.2.0"}, headers=people.as_admin)
    assert (await client.get("/api/app-config")).json() == {"min_version": "1.2.0"}


async def test_audit_log(client: httpx.AsyncClient, people: People) -> None:
    async def find(**params: Any) -> list[dict[str, Any]]:
        found = await client.get("/api/audit-log", params=params, headers=people.as_admin)
        assert found.status_code == 200, found.text
        assert found.json()["total"] == len(found.json()["items"])
        return found.json()["items"]

    period = {"from": (utcnow() - timedelta(days=1)).isoformat(), "to": utcnow().isoformat()}
    history = f"/api/pets/{people.rex.id}/positions"
    seen = await client.get(history, params=period, headers=people.as_operator)
    assert seen.status_code == 200, seen.text
    changed = await client.patch(
        f"/api/owners/{people.ana.id}", json={"city": "Beograd"}, headers=people.as_ana
    )
    assert changed.status_code == 200, changed.text

    last, before = (await find())[:2]
    assert last["action"] == "owner.updated"
    assert last["subjects"] == [
        {"kind": "owner", "id": str(people.ana.id), "name": f"Ana {people.ana.user.last_name}"}
    ]
    assert last["details"]["fields"] == ["city"]
    assert before["action"] == "history.viewed"
    assert before["actor"]["role"] == "OPERATOR"
    assert before["subjects"][0]["name"] == "Reks"

    assert [row["action"] for row in await find(group="history")] == ["history.viewed"]
    assert len(await find(group=["history", "owner"])) == 2
    assert [row["action"] for row in await find(q="saric")] == ["owner.updated"]
    assert [row["action"] for row in await find(pet_id=people.rex.id)] == ["history.viewed"]
    assert await find(until=(utcnow() - timedelta(minutes=5)).isoformat()) == []


def test_every_recorded_action_is_known() -> None:
    """An unknown one would only fail when somebody does it."""
    import re
    from pathlib import Path

    code = "".join(path.read_text() for path in Path("app").rglob("*.py"))
    recorded = set(re.findall(r'audit\.record\(\s*db,\s*"([\w.]+)"', code))
    known = {str(action) for action in audit.AuditAction}
    assert len(recorded) > 40
    assert recorded <= known
    # Those that are chosen elsewhere must be written somewhere too.
    assert {action for action in known if code.count(f'"{action}"') < 2} == set()


async def test_system_status(client: httpx.AsyncClient, people: People) -> None:
    traccar = Traccar()
    app.dependency_overrides[get_traccar] = lambda: traccar
    before = (await client.get("/api/system", headers=people.as_admin)).json()
    assert (before["worker_ok"], before["traccar_ok"], before["backup_ok"]) == (False, True, False)
    await worker.beat()
    await worker.beat(watchdog.BACKUP)
    traccar.down = True
    after = (await client.get("/api/system", headers=people.as_admin)).json()
    assert (after["worker_ok"], after["traccar_ok"], after["backup_ok"]) == (True, False, True)


async def test_admins_hear_when_the_worker_stops(
    db: AsyncSession, people: People, clock: Clock
) -> None:
    async def told() -> list[str]:
        query = (
            select(User.role)
            .join(Notification, Notification.user_id == User.id)
            .where(Notification.alarm_id.is_(None))
        )
        return [role.value for role in await db.scalars(query)]

    # Never started: there is nothing to compare with.
    assert await watchdog.check() == []
    await worker.beat()
    clock.advance(minutes=1)
    assert await watchdog.check() == []
    clock.advance(minutes=2)
    assert await watchdog.check() == ["worker"]
    clock.advance(minutes=2)
    assert await watchdog.check() == []
    assert await told() == ["ADMIN"]
    # The next stop is reported again.
    await worker.beat()
    clock.advance(minutes=3)
    assert await watchdog.check() == ["worker"]
    assert len(await told()) == 2


async def test_admins_hear_when_backups_stop(
    db: AsyncSession, people: People, clock: Clock
) -> None:
    await worker.beat(watchdog.BACKUP)
    clock.advance(hours=30)
    await worker.beat()
    assert await watchdog.check() == []
    clock.advance(hours=7)
    await worker.beat()
    assert await watchdog.check() == ["backup"]


async def test_clean_up_runs_once_a_day(
    db: AsyncSession, clock: Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    runs = []

    async def run() -> None:
        runs.append(clock.time)

    monkeypatch.setattr(worker.retention, "run", run)
    assert await worker.clean_up()
    assert not await worker.clean_up()
    clock.advance(hours=23)
    assert not await worker.clean_up()
    clock.advance(hours=2)
    assert await worker.clean_up()
    assert len(runs) == 2
    assert await db.scalar(
        select(WorkerHeartbeat.last_beat_at).where(WorkerHeartbeat.name == watchdog.CLEAN_UP)
    )
