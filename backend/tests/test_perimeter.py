"""The perimeter (chapter 6): the most important part of the system."""

import asyncio
import random
import sys
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Alarm,
    AlarmEvent,
    AlarmStatus,
    AppSetting,
    Device,
    PauseReason,
    Perimeter,
    PerimeterMode,
    PerimeterState,
    PerimeterStateLog,
    PetPositionState,
    Position,
)
from app.services import perimeter, tracking, walks
from app.services.perimeter import Rules, Standing, Vote, classify, next_standing
from tests.conftest import Clock, People
from tests.test_tracking import (  # noqa: F401  (fixtures)
    Assign,
    FakeTraccar,
    assign,
    fake,
    payload,
    receive,
    traccar,
)

sys.path.insert(0, str(Path(__file__).parents[2] / "tools"))

from simulator.__main__ import place
from simulator.scenarios import EDGE_M, SCENARIOS, Fix

HOME = (45.2571, 19.8479)
CIRCLE = {
    "name": "Dvorište",
    "shape": "CIRCLE",
    "center": {"lat": HOME[0], "lon": HOME[1]},
    "radius_m": EDGE_M,
}
INSIDE, SUSPECT, OUTSIDE, UNKNOWN = (
    PetPositionState.INSIDE,
    PetPositionState.SUSPECT,
    PetPositionState.OUTSIDE,
    PetPositionState.UNKNOWN,
)


# --- the rules, without a database -----------------------------------------


@pytest.mark.parametrize(
    ("distance", "accuracy", "vote"),
    [
        (0, 5, Vote.INSIDE),
        (0.1, 5, Vote.BORDER),
        # 15 m of tolerance and the accuracy of the position.
        (20, 5, Vote.BORDER),
        (20.1, 5, Vote.OUTSIDE),
        # An unknown accuracy counts as 15 m.
        (30, None, Vote.BORDER),
        (30.1, None, Vote.OUTSIDE),
        (30.1, 0, Vote.OUTSIDE),
        # A very bad one counts as 30 m, so that it cannot hide an escape.
        (45, 500, Vote.BORDER),
        (45.1, 500, Vote.OUTSIDE),
    ],
)
def test_votes(distance: float, accuracy: float | None, vote: Vote) -> None:
    assert classify(distance, accuracy, 15, Rules()) is vote


def follow(votes: str, start: PetPositionState = INSIDE, *, paused: bool = False) -> list[str]:
    standing = Standing(start)
    seen = []
    for letter in votes:
        vote = {"i": Vote.INSIDE, "b": Vote.BORDER, "o": Vote.OUTSIDE}[letter]
        standing = next_standing(standing, vote, quiet=paused)
        seen.append(standing.position.value)
    return seen


@pytest.mark.parametrize(
    ("start", "votes", "expected"),
    [
        (INSIDE, "ioi", [INSIDE, SUSPECT, INSIDE]),
        (INSIDE, "oo", [SUSPECT, OUTSIDE]),
        # The border changes nothing, in any state.
        (INSIDE, "bobo", [INSIDE, SUSPECT, SUSPECT, OUTSIDE]),
        (INSIDE, "obi", [SUSPECT, SUSPECT, INSIDE]),
        # Two in a row are needed to come back.
        (OUTSIDE, "ioii", [OUTSIDE, OUTSIDE, OUTSIDE, INSIDE]),
        (OUTSIDE, "ibi", [OUTSIDE, OUTSIDE, INSIDE]),
        # One vote each does not add up over time.
        (INSIDE, "oioi", [SUSPECT, INSIDE, SUSPECT, INSIDE]),
        (UNKNOWN, "bi", [UNKNOWN, INSIDE]),
        (UNKNOWN, "oo", [SUSPECT, OUTSIDE]),
    ],
)
def test_states(start: PetPositionState, votes: str, expected: list[PetPositionState]) -> None:
    assert follow(votes, start) == expected


def test_a_paused_perimeter_follows_the_pet_without_suspicion() -> None:
    assert follow("ooiib", paused=True) == [INSIDE, OUTSIDE, OUTSIDE, INSIDE, INSIDE]
    assert follow("oi", UNKNOWN, paused=True) == [UNKNOWN, INSIDE]


# --- with the database -----------------------------------------------------


class World:
    """One dog with a collar and a circle of 60 m around its home."""

    def __init__(
        self, client: httpx.AsyncClient, db: AsyncSession, people: People, clock: Clock
    ) -> None:
        self.client, self.db, self.people, self.clock = client, db, people, clock
        self.pet_id, self.bela_id = people.rex.id, people.bela.id
        self.url = f"/api/pets/{self.pet_id}/perimeter"

    async def draw(self, **changes: object) -> dict[str, Any]:
        response = await self.client.put(
            self.url, json=CIRCLE | changes, headers=self.people.as_operator
        )
        assert response.status_code == 200, response.text
        return response.json()

    async def send(self, east: float, *, ago: float = 0, **values: object) -> None:
        """A position `east` meters from home, with an accuracy of 5 m."""
        lat, lon = place(list(HOME), Fix(at=0, sent=0, east=east, north=0))
        body = payload(ago=ago, **({"latitude": lat, "longitude": lon, "accuracy": 5.0} | values))
        await receive(self.client, body)

    async def walk(self, *places: float, every: float = 10) -> None:
        for east in places:
            self.clock.advance(seconds=every)
            await self.send(east)

    async def state(self) -> PerimeterState:
        query = select(PerimeterState).where(PerimeterState.pet_id == self.pet_id)
        row = await self.db.scalar(query, execution_options={"populate_existing": True})
        assert row is not None
        return row

    async def alarms(self) -> list[Alarm]:
        query = select(Alarm).order_by(Alarm.opened_at, Alarm.created_at)
        return list(await self.db.scalars(query, execution_options={"populate_existing": True}))

    async def events(self) -> list[str]:
        query = select(AlarmEvent.type).order_by(AlarmEvent.at, AlarmEvent.created_at)
        return [value.value for value in await self.db.scalars(query)]

    async def wait(self, *, step: float = 5, **time: float) -> None:
        """Nothing arrives, and the worker looks every few seconds."""
        end = self.clock.time + timedelta(**time)
        while self.clock.time < end:
            self.clock.advance(seconds=step)
            await perimeter.sweep()
            await walks.sweep()


@pytest.fixture
async def world(
    client: httpx.AsyncClient,
    db: AsyncSession,
    people: People,
    clock: Clock,
    assign: Assign,  # noqa: F811
) -> World:
    result = World(client, db, people, clock)
    await assign(people.rex, 1, report_interval_s=10)
    await result.draw()
    return result


Play = Callable[..., Awaitable[None]]


@pytest.fixture
def play(world: World) -> Play:
    """Send a scenario of the simulator, while the worker does its checks."""

    async def _play(name: str, seed: int = 1, *, then: timedelta = timedelta()) -> None:
        begun = world.clock.time
        for fix in SCENARIOS[name](10, random.Random(seed)):  # noqa: S311
            while world.clock.time < begun + timedelta(seconds=fix.sent):
                world.clock.advance(seconds=5)
                await perimeter.sweep()
                await walks.sweep()
            lat, lon = place(list(HOME), fix)
            moment = (begun + timedelta(seconds=fix.at)).isoformat()
            await receive(
                world.client,
                payload(
                    latitude=lat,
                    longitude=lon,
                    accuracy=fix.accuracy,
                    fixTime=moment,
                    deviceTime=moment,
                ),
            )
        await world.wait(step=15, seconds=then.total_seconds())

    return _play


SEEDS = range(1, 4)


@pytest.mark.parametrize("seed", SEEDS)
@pytest.mark.parametrize("name", ["inside", "jitter", "single_spike"])
async def test_scenarios_without_an_alarm(world: World, play: Play, name: str, seed: int) -> None:
    await play(name, seed, then=timedelta(minutes=5))
    assert await world.alarms() == []
    assert (await world.state()).pet_position_state is INSIDE
    was_suspect = await world.db.scalar(
        select(func.count())
        .select_from(PerimeterStateLog)
        .where(PerimeterStateLog.to_position_state == SUSPECT)
    )
    assert was_suspect == (1 if name == "single_spike" else 0)


@pytest.mark.parametrize("seed", SEEDS)
async def test_escape(world: World, play: Play, seed: int) -> None:
    await play("escape", seed, then=timedelta(minutes=30))
    (alarm,) = await world.alarms()
    assert (alarm.type, alarm.severity) == ("PERIMETER_EXIT", "CRITICAL")
    assert (alarm.status, alarm.confirmed) == (AlarmStatus.OPEN, True)
    assert await world.events() == ["OPENED"]


async def test_escape_signal_lost(world: World, play: Play) -> None:
    await play("escape_signal_lost")
    assert (await world.state()).pet_position_state is SUSPECT
    await world.wait(minutes=2, seconds=55)
    assert await world.alarms() == []
    await world.wait(seconds=10)
    (alarm,) = await world.alarms()
    assert (alarm.status, alarm.confirmed) == (AlarmStatus.OPEN, False)
    await world.wait(step=30, minutes=20)
    assert len(await world.alarms()) == 1


async def test_escape_return(world: World, play: Play) -> None:
    await play("escape_return")
    (alarm,) = await world.alarms()
    assert alarm.returned_at and alarm.resolved_at
    assert alarm.resolved_at - alarm.returned_at == timedelta(minutes=10)
    assert (alarm.status, alarm.resolution) == (AlarmStatus.RESOLVED, "RETURNED")
    assert alarm.resolved_by_id is None
    assert await world.events() == ["OPENED", "RETURNED", "RESOLVED"]


@pytest.mark.parametrize("seed", SEEDS)
async def test_late_batch(world: World, play: Play, seed: int) -> None:
    await play("late_batch", seed)
    assert len(await world.alarms()) == 1
    fixes = {fix.at for fix in SCENARIOS["late_batch"](10, random.Random(seed))}  # noqa: S311
    times = list(await world.db.scalars(select(Position.fix_time).order_by(Position.fix_time)))
    assert len(times) == len(fixes)
    state = await world.state()
    assert (state.pet_position_state, state.last_evaluated_fix_at) == (OUTSIDE, times[-1])


async def test_two_positions_at_once_make_one_alarm(world: World) -> None:
    await world.walk(0, 0)
    world.clock.advance(seconds=60)
    await asyncio.gather(*(world.send(200, ago=ago) for ago in range(8)))
    assert len(await world.alarms()) <= 1
    await world.walk(200, 200)
    assert len(await world.alarms()) == 1


async def test_what_does_not_count(world: World) -> None:
    await world.walk(0)
    before = (await world.state()).last_evaluated_fix_at
    # Wi-Fi and the mobile network can be a kilometer off.
    world.clock.advance(seconds=10)
    for _ in range(3):
        world.clock.advance(seconds=10)
        await world.send(900, valid=False)
    # Older than what was already looked at.
    for ago in (120, 90, 100):
        await world.send(900, ago=ago)
    state = await world.state()
    assert (state.pet_position_state, state.last_evaluated_fix_at) == (INSIDE, before)
    assert await world.alarms() == []


async def test_a_late_but_newest_position_counts(world: World) -> None:
    await world.walk(0)
    world.clock.advance(minutes=30)
    await world.send(300, ago=1200)
    await world.send(320, ago=1190)
    (alarm,) = await world.alarms()
    row = await world.db.get(Position, alarm.trigger_position_id)
    assert row and alarm.opened_at - row.fix_time == timedelta(seconds=1190)


async def test_a_collar_with_a_fast_clock_is_still_followed(world: World) -> None:
    await world.send(0, ago=-240)
    await world.walk(200, 200)
    assert len(await world.alarms()) == 1


async def test_the_border_does_not_stop_the_time_limit(world: World) -> None:
    await world.walk(0, 200)
    for _ in range(9):
        await world.wait(seconds=20)
        await world.send(70)
    assert [alarm.confirmed for alarm in await world.alarms()] == [False]


@pytest.mark.parametrize(
    ("interval", "supports", "limit"),
    [(10, False, 180), (300, False, 450), (300, True, 180), (None, False, 180)],
)
async def test_time_limit_follows_the_device(
    world: World, interval: int | None, supports: bool, limit: int
) -> None:
    device = await world.db.scalar(select(Device))
    assert device
    device.report_interval_s, device.supports_interval_command = interval, supports
    await world.db.commit()
    await world.walk(0, 200)
    await world.wait(seconds=limit - 5)
    assert await world.alarms() == []
    await world.wait(seconds=5)
    assert len(await world.alarms()) == 1


async def test_an_unconfirmed_alarm_is_confirmed_by_the_next_position(world: World) -> None:
    await world.walk(0, 200)
    await world.wait(minutes=4)
    assert [alarm.confirmed for alarm in await world.alarms()] == [False]
    await world.walk(210)
    assert [alarm.confirmed for alarm in await world.alarms()] == [True]
    assert await world.events() == ["OPENED", "CONFIRMED"]


async def test_leaving_again_continues_the_same_alarm(world: World) -> None:
    await world.walk(0, 200, 200, 0, 0)
    await world.wait(minutes=6)
    await world.walk(200, 200)
    (alarm,) = await world.alarms()
    assert (alarm.status, alarm.returned_at) == (AlarmStatus.OPEN, None)
    await world.wait(step=30, minutes=30)
    await world.walk(0, 0)
    await world.wait(minutes=9, seconds=50)
    assert (await world.alarms())[0].status is AlarmStatus.OPEN
    await world.wait(seconds=15)
    assert (await world.alarms())[0].status is AlarmStatus.RESOLVED
    assert await world.events() == ["OPENED", "RETURNED", "LEFT_AGAIN", "RETURNED", "RESOLVED"]
    # The next time is a new alarm.
    await world.walk(200, 200)
    assert [alarm.status for alarm in await world.alarms()] == ["RESOLVED", "OPEN"]


async def test_no_alarm_while_paused(world: World) -> None:
    await world.walk(0)
    state = await world.state()
    state.state, state.pause_reason = PerimeterMode.PAUSED, PauseReason.WALK
    state.paused_at = world.clock.time
    state.planned_resume_at = world.clock.time + timedelta(hours=1)
    await world.db.commit()
    await world.walk(200, 200)
    await world.wait(minutes=10)
    assert await world.alarms() == []
    assert (await world.state()).pet_position_state is OUTSIDE


async def test_every_change_of_state_is_written_down(world: World) -> None:
    await world.walk(0, 200, 200, 0, 0)
    rows = (
        await world.db.execute(
            select(
                PerimeterStateLog.from_position_state,
                PerimeterStateLog.to_position_state,
                PerimeterStateLog.changed_by_id,
            ).order_by(PerimeterStateLog.at, PerimeterStateLog.created_at)
        )
    ).all()
    assert [(row[0], row[1]) for row in rows] == [
        (UNKNOWN, INSIDE),
        (INSIDE, SUSPECT),
        (SUSPECT, OUTSIDE),
        (OUTSIDE, INSIDE),
    ]
    assert {row[2] for row in rows} == {None}


async def test_settings_can_change_the_limits(world: World) -> None:
    world.db.add(AppSetting(key="perimeter.suspect_minutes", value=1))
    await world.db.commit()
    await world.walk(0, 200)
    await world.wait(seconds=65)
    assert len(await world.alarms()) == 1


async def test_the_collar_is_asked_to_send_faster(
    world: World,
    traccar: tracking.Traccar,  # noqa: F811
    fake: FakeTraccar,  # noqa: F811
) -> None:
    device = await world.db.scalar(select(Device))
    assert device
    device.supports_interval_command, device.report_interval_s = True, 300
    await world.db.commit()
    pace = perimeter.Pace()

    async def asked() -> list[int]:
        for _ in range(3):
            await pace.run(traccar)
        sent = [item["attributes"]["frequency"] for item in fake.commands]
        assert {item["type"] for item in fake.commands} <= {"positionPeriodic"}
        fake.commands.clear()
        return sent

    await world.walk(0)
    assert await asked() == []
    await world.walk(200)
    assert await asked() == [10]
    await world.walk(200)
    assert await asked() == []
    await world.walk(0, 0)
    assert await asked() == [300]
    # A collar that refuses is asked again after a minute, not every time.
    fake.down = True
    await world.walk(200)
    assert await asked() == []
    fake.down = False
    assert await asked() == []
    world.clock.advance(seconds=61)
    assert await asked() == [10]


# --- drawing ---------------------------------------------------------------

SQUARE = [
    {"lat": round(HOME[0] + north, 6), "lon": round(HOME[1] + east, 6)}
    for north, east in ((-0.001, -0.001), (-0.001, 0.001), (0.001, 0.001), (0.001, -0.001))
]


async def test_a_polygon_works_like_a_circle(world: World) -> None:
    drawn = await world.draw(shape="POLYGON", center=None, radius_m=None, points=SQUARE)
    assert (drawn["points"], drawn["center"], drawn["buffer_m"]) == (SQUARE, None, 15)
    # The edge is about 78 m to the east.
    await world.walk(0, 70, 95, 200, 200)
    (alarm,) = await world.alarms()
    assert alarm.details["distance_m"] == pytest.approx(200 - 78, abs=2)


async def test_a_change_makes_a_new_version(world: World) -> None:
    await world.walk(0, 200, 200)
    await world.draw(radius_m=100, buffer_m=20)
    rows = list(await world.db.scalars(select(Perimeter).order_by(Perimeter.created_at)))
    assert [(row.radius_m, row.is_current) for row in rows] == [(60, False), (100, True)]
    # The pet does not become safe only because the line was moved.
    state = await world.state()
    assert (state.pet_position_state, state.inside_votes) == (OUTSIDE, 0)
    await world.walk(90, 90)
    assert (await world.state()).pet_position_state is INSIDE


@pytest.mark.parametrize(
    ("change", "field", "code"),
    [
        ({"radius_m": 29}, "radius_m", "greater_than_equal"),
        ({"radius_m": None}, "radius_m", "missing"),
        ({"center": None}, "center", "missing"),
        ({"name": " "}, "name", "string_too_short"),
        ({"shape": "POLYGON", "points": SQUARE[:2]}, "points", "too_few_points"),
        (
            {"shape": "POLYGON", "points": [SQUARE[0], SQUARE[2], SQUARE[1], SQUARE[3]]},
            "points",
            "not_a_simple_shape",
        ),
        ({"shape": "POLYGON", "points": [SQUARE[0]] * 4}, "points", "not_a_simple_shape"),
    ],
)
async def test_impossible_shapes(
    world: World, change: dict[str, object], field: str, code: str
) -> None:
    response = await world.client.put(
        world.url, json=CIRCLE | change, headers=world.people.as_operator
    )
    assert (response.status_code, response.json()["fields"]) == (422, {field: code})
    assert await world.db.scalar(select(func.count()).select_from(Perimeter)) == 1


async def test_who_may_draw_and_see(world: World) -> None:
    people = world.people
    for headers, read, write in (
        (people.as_ana, 200, 403),
        (people.as_nikola, 404, 404),
        (people.as_operator, 200, 200),
        (people.as_admin, 200, 200),
    ):
        assert (await world.client.get(world.url, headers=headers)).status_code == read
        response = await world.client.put(world.url, json=CIRCLE, headers=headers)
        assert response.status_code == write
    bela = f"/api/pets/{world.bela_id}/perimeter"
    response = await world.client.get(bela, headers=people.as_operator)
    assert (response.status_code, response.json()) == (200, None)


async def test_the_live_channel_shows_the_perimeter_and_the_alarm(world: World) -> None:
    await world.walk(0, 200, 200)
    ana, nikola = [
        (await world.client.get("/api/live/positions", headers=headers)).json()["pets"]
        for headers in (world.people.as_ana, world.people.as_nikola)
    ]
    assert nikola == []
    assert ana[0]["perimeter"]["position_state"] == "OUTSIDE"
    assert ana[0]["perimeter"]["radius_m"] == EDGE_M
    assert [(item["type"], item["confirmed"]) for item in ana[0]["alarms"]] == [
        ("PERIMETER_EXIT", True)
    ]


async def test_another_collar_starts_from_nothing(
    world: World,
    traccar: tracking.Traccar,  # noqa: F811
) -> None:
    await world.walk(0, 200)
    device = await world.db.scalar(select(Device))
    assert device
    url = f"/api/devices/{device.id}/return"
    assert (await world.client.post(url, json={}, headers=world.people.as_admin)).status_code == 200
    state = await world.state()
    assert (state.pet_position_state, state.outside_votes, state.suspect_since) == (
        UNKNOWN,
        0,
        None,
    )
    await world.wait(minutes=10)
    # What the returned collar still sends does not concern the pet.
    await world.send(300)
    await world.send(300, ago=600)
    assert await world.alarms() == []


# --- alarms ----------------------------------------------------------------


async def act(world: World, action: str, body: object = None, *, who: str = "operator") -> Any:
    (alarm, *_) = [row for row in await world.alarms() if row.status != "RESOLVED"] or (
        await world.alarms()
    )
    return await world.client.post(
        f"/api/alarms/{alarm.id}/{action}", json=body, headers=getattr(world.people, f"as_{who}")
    )


async def test_an_alarm_cannot_be_closed_while_the_pet_is_out(world: World) -> None:
    await world.walk(0, 200, 200)
    for resolution in ("RETURNED", "FOUND", "OWNER_WALK", "STOLEN", "OTHER"):
        response = await act(world, "resolve", {"resolution": resolution})
        assert (response.status_code, response.json()["code"]) == (409, "pet_is_outside")
    await world.walk(0, 0)
    response = await act(world, "resolve", {"resolution": "OTHER", "note": "Bio kod komšije"})
    assert (response.status_code, response.json()["status"]) == (200, "RESOLVED")
    assert response.json()["resolution_note"] == "Bio kod komšije"
    # Closing it again changes nothing.
    again = await act(world, "resolve", {"resolution": "FOUND"})
    assert (again.status_code, again.json()["resolution"]) == (200, "OTHER")


async def test_a_false_alarm_starts_counting_again(world: World) -> None:
    await world.walk(0, 200, 200)
    response = await act(world, "resolve", {"resolution": "FALSE_ALARM"})
    assert response.status_code == 200
    state = await world.state()
    assert (state.pet_position_state, state.outside_votes) == (UNKNOWN, 0)
    await world.walk(200)
    assert len(await world.alarms()) == 1
    await world.walk(200)
    assert [row.status for row in await world.alarms()] == ["RESOLVED", "OPEN"]


async def test_the_first_one_takes_the_alarm(world: World) -> None:
    await world.walk(0, 200, 200)
    first = await act(world, "acknowledge", who="ana")
    assert (first.status_code, first.json()["status"]) == (200, "ACKNOWLEDGED")
    assert first.json()["acknowledged_via"] == "APP"
    second = await act(world, "acknowledge")
    assert second.json()["acknowledged_by"] == first.json()["acknowledged_by"] == "Ana Šarić"
    assert (await act(world, "notes", {"note": "Zvao sam vlasnika"})).status_code == 200
    assert await world.events() == ["OPENED", "ACKNOWLEDGED", "NOTE"]
    # Taking it over does not stop it from being closed when the pet comes back.
    await world.walk(0, 0)
    await world.wait(minutes=11)
    (alarm,) = await world.alarms()
    assert alarm.status is AlarmStatus.RESOLVED
    assert (await act(world, "acknowledge")).json()["status"] == "RESOLVED"


async def test_who_sees_alarms(world: World) -> None:
    await world.walk(0, 200, 200)
    (alarm,) = await world.alarms()
    people, client = world.people, world.client
    for headers, total, status in (
        (people.as_ana, 1, 200),
        (people.as_nikola, 0, 404),
        (people.as_operator, 1, 200),
        (people.as_admin, 1, 200),
    ):
        listed = await client.get("/api/alarms", headers=headers)
        assert listed.json()["total"] == total
        one = await client.get(f"/api/alarms/{alarm.id}", headers=headers)
        assert one.status_code == status
    for action, body in (
        ("acknowledge", None),
        ("notes", {"note": "x"}),
        ("resolve", {"resolution": "FALSE_ALARM"}),
    ):
        assert (await act(world, action, body, who="nikola")).status_code == 404
    detail = (await client.get(f"/api/alarms/{alarm.id}", headers=people.as_operator)).json()
    assert [event["type"] for event in detail["events"]] == ["OPENED"]
    assert detail["position"]["lat"] == pytest.approx(HOME[0], abs=1e-5)
    query = {"status": "RESOLVED", "pet_id": str(world.pet_id)}
    listed = await client.get("/api/alarms", params=query, headers=people.as_operator)
    assert listed.json() == {"items": [], "total": 0}


async def test_the_worker_continues_after_a_restart(world: World) -> None:
    """Everything the checks need is in the database."""
    await world.walk(0, 200)
    world.clock.advance(minutes=20)
    await asyncio.gather(perimeter.sweep(), perimeter.sweep())
    (alarm,) = await world.alarms()
    assert (alarm.confirmed, alarm.opened_at) == (False, world.clock.time)


def test_the_clock_of_the_tests_is_not_real(clock: Clock) -> None:
    clock.time = datetime.fromisoformat("2030-01-01T00:00:00+00:00")
    assert perimeter.utcnow().year == 2030
