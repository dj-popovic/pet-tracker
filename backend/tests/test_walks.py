"""Pausing the perimeter for a walk (chapter 6.3)."""

import asyncio
from datetime import datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import func, select

from app.models import (
    AlarmStatus,
    AuditLog,
    DeviceAssignment,
    PerimeterMode,
    PerimeterStateLog,
    PetPositionState,
    Position,
)
from app.services import walks
from tests.test_perimeter import Play, World, act, play, world  # noqa: F401  (fixtures)
from tests.test_tracking import assign, fake, traccar  # noqa: F401  (fixtures)

# ruff: noqa: F811

ARMED, PAUSED = PerimeterMode.ARMED, PerimeterMode.PAUSED
INSIDE, OUTSIDE, UNKNOWN = (
    PetPositionState.INSIDE,
    PetPositionState.OUTSIDE,
    PetPositionState.UNKNOWN,
)


async def pause(
    world: World, *, who: str = "ana", reason: str = "WALK", at: datetime | None = None, **t: float
) -> Any:
    until = at or world.clock.time + timedelta(**(t or {"hours": 1}))
    return await world.client.post(
        f"{world.url}/pause",
        json={"reason": reason, "resume_at": until.isoformat()},
        headers=getattr(world.people, f"as_{who}"),
    )


async def resume(world: World, *, who: str = "ana", confirm: bool = False) -> Any:
    return await world.client.post(
        f"{world.url}/resume",
        json={"confirm_outside": confirm},
        headers=getattr(world.people, f"as_{who}"),
    )


async def reasons(world: World) -> list[tuple[str, bool]]:
    """Of the changes of the mode, and whether a person made them."""
    rows = await world.db.execute(
        select(PerimeterStateLog.reason, PerimeterStateLog.changed_by_id)
        .where(PerimeterStateLog.from_state != PerimeterStateLog.to_state)
        .order_by(PerimeterStateLog.at, PerimeterStateLog.created_at)
    )
    return [(reason.value, by is not None) for reason, by in rows]


# --- the scenarios ---------------------------------------------------------


@pytest.mark.parametrize("seed", range(1, 4))
async def test_walk(world: World, play: Play, seed: int) -> None:
    await world.walk(0, 0)
    assert (await pause(world)).status_code == 200
    await play("walk", seed)
    assert (await world.state()).state is PAUSED
    response = await resume(world)
    assert (response.status_code, response.json()["state"]) == (200, "ARMED")
    await world.wait(minutes=2)
    assert await world.alarms() == []
    # The way is in the history like any other.
    total = await world.db.scalar(select(func.count()).select_from(Position))
    assert total and total > 100
    assert await reasons(world) == [("PAUSED", True), ("RESUMED", True)]


@pytest.mark.parametrize("seed", range(1, 4))
async def test_walk_forgotten(world: World, play: Play, seed: int) -> None:
    await pause(world, minutes=30)
    await play("walk_forgotten", seed, then=timedelta(minutes=4))
    assert (await world.state()).state is PAUSED
    await world.wait(minutes=2)
    state = await world.state()
    assert (state.state, state.pet_position_state) == (ARMED, INSIDE)
    assert (state.pause_reason, state.planned_resume_at, state.reminded_at) == (None, None, None)
    assert await world.alarms() == []
    assert await reasons(world) == [("PAUSED", True), ("PET_HOME", False)]


async def test_walk_overdue(world: World, play: Play) -> None:
    begun = world.clock.time
    await pause(world, minutes=30)
    await play("walk_overdue")
    state = await world.state()
    assert state.reminded_at == begun + timedelta(minutes=30)
    await world.wait(minutes=19, seconds=50)
    assert await world.alarms() == []
    await world.wait(seconds=15)
    (alarm,) = await world.alarms()
    assert (alarm.type, alarm.severity, alarm.status) == ("WALK_OVERDUE", "HIGH", "OPEN")
    assert alarm.opened_at == begun + timedelta(minutes=60)
    assert alarm.trigger_position_id is not None
    await world.wait(step=30, minutes=40)
    assert len(await world.alarms()) == 1


# --- pausing ---------------------------------------------------------------


async def test_a_pause_can_be_repeated_and_moved(world: World) -> None:
    await world.walk(0, 0)
    begun = world.clock.time
    first = await pause(world, hours=1)
    until = begun + timedelta(hours=1)
    assert first.json()["state"] == "PAUSED"
    paused = first.json()["pause"]
    assert paused["reason"] == "WALK"
    assert datetime.fromisoformat(paused["since"]) == begun
    assert datetime.fromisoformat(paused["until"]) == until
    world.clock.advance(minutes=10)
    # The phone did not get the answer and asks again.
    again = await pause(world, at=until)
    assert again.json() == first.json()
    longer = await pause(world, at=until + timedelta(hours=1), reason="VET")
    assert longer.json()["pause"]["reason"] == "VET"
    assert longer.json()["pause"]["since"] == paused["since"]
    assert await reasons(world) == [("PAUSED", True)]
    actions = list(await world.db.scalars(select(AuditLog.action).order_by(AuditLog.created_at)))
    assert actions[-2:] == ["perimeter.paused", "perimeter.pause_changed"]


async def test_how_long_a_pause_may_be(world: World) -> None:
    await world.walk(0, 0)
    for time in ({"seconds": -1}, {"hours": 12, "minutes": 1}):
        response = await pause(world, **time)
        assert (response.status_code, list(response.json()["fields"])) == (422, ["resume_at"])
    begun = world.clock.time
    assert (await pause(world, hours=12)).status_code == 200
    world.clock.advance(hours=11)
    # An owner may not keep it off for longer by moving it again and again. Staff may.
    later = begun + timedelta(hours=13)
    refused = await pause(world, at=later)
    assert refused.json()["fields"] == {"resume_at": "pause_too_long"}
    assert (await pause(world, at=later, who="operator")).status_code == 200
    too_late = world.clock.time + timedelta(hours=12, minutes=1)
    assert (await pause(world, at=too_late, who="operator")).status_code == 422


async def test_who_may_pause(world: World) -> None:
    await world.walk(0, 0)
    for who, status in (("nikola", 404), ("operator", 200), ("admin", 200), ("ana", 200)):
        assert (await pause(world, who=who)).status_code == status
        assert (await resume(world, who=who)).status_code == status


async def test_without_a_perimeter_there_is_nothing_to_pause(world: World) -> None:
    url = f"/api/pets/{world.bela_id}/perimeter"
    until = (world.clock.time + timedelta(hours=1)).isoformat()
    for action, body in (("pause", {"reason": "WALK", "resume_at": until}), ("resume", {})):
        response = await world.client.post(
            f"{url}/{action}", json=body, headers=world.people.as_nikola
        )
        assert (response.status_code, response.json()["code"]) == (409, "no_perimeter")


async def test_pausing_says_that_the_pet_is_with_somebody(world: World) -> None:
    await world.walk(0, 200, 200)
    assert (await pause(world)).status_code == 200
    (alarm,) = await world.alarms()
    assert (alarm.status, alarm.resolution) == (AlarmStatus.RESOLVED, "OWNER_WALK")
    assert alarm.resolved_by_id is not None
    await world.walk(200, 300, 300)
    assert len(await world.alarms()) == 1


async def test_a_suspicion_ends_with_the_pause(world: World) -> None:
    await world.walk(0, 200)
    await pause(world)
    await world.walk(200, 200)
    await world.wait(minutes=10)
    assert await world.alarms() == []


# --- coming back -----------------------------------------------------------


async def test_resuming_with_the_pet_outside_must_be_confirmed(world: World) -> None:
    await world.walk(0, 0)
    await pause(world)
    await world.walk(200, 200)
    refused = await resume(world)
    assert (refused.status_code, refused.json()["code"]) == (409, "resume_outside")
    assert (await world.state()).state is PAUSED
    accepted = await resume(world, confirm=True)
    assert (accepted.json()["state"], accepted.json()["pause"]) == ("ARMED", None)
    state = await world.state()
    assert (state.pet_position_state, state.outside_votes) == (UNKNOWN, 0)
    # From now on the usual rules.
    await world.walk(200)
    assert await world.alarms() == []
    await world.walk(200)
    assert [alarm.type for alarm in await world.alarms()] == ["PERIMETER_EXIT"]


async def test_one_position_outside_is_enough_to_ask(world: World) -> None:
    await world.walk(0, 0)
    await pause(world)
    await world.walk(200)
    assert (await resume(world)).json()["code"] == "resume_outside"
    # And one inside is enough not to.
    await world.walk(200, 0)
    assert (await resume(world)).status_code == 200
    assert (await world.state()).pet_position_state is UNKNOWN


async def test_resuming_without_a_fresh_place_must_be_confirmed(world: World) -> None:
    await world.walk(0, 0)
    await pause(world)
    await world.wait(minutes=9, seconds=55)
    world.clock.advance(seconds=10)
    refused = await resume(world)
    assert (refused.status_code, refused.json()["code"]) == (409, "resume_unknown")
    assert (await resume(world, confirm=True)).status_code == 200
    # Pressing it twice changes nothing.
    assert (await resume(world)).json()["state"] == "ARMED"
    assert await reasons(world) == [("PAUSED", True), ("RESUMED", True)]


async def test_an_old_place_at_home_does_not_end_the_pause(world: World) -> None:
    await pause(world, minutes=30)
    await world.walk(0, 0)
    await world.wait(minutes=31)
    state = await world.state()
    assert state.state is PAUSED
    assert state.reminded_at is not None
    # As soon as it is known that the pet is at home, it does.
    await world.walk(0)
    await world.wait(seconds=5)
    assert (await world.state()).state is ARMED


async def test_what_was_before_the_walk_does_not_count(world: World) -> None:
    """The collar is silent since the pet left, and it was at home then."""
    await world.walk(0, 0, 0)
    await pause(world, minutes=5)
    await world.wait(minutes=6)
    assert (await world.state()).state is PAUSED


# --- an overdue walk -------------------------------------------------------


async def overdue(world: World) -> None:
    await world.walk(0, 0)
    await pause(world, minutes=30)
    await world.walk(200, 200)
    await world.wait(step=30, minutes=61)
    assert [alarm.type for alarm in await world.alarms()] == ["WALK_OVERDUE"]


async def test_more_time_answers_the_reminder(world: World) -> None:
    await overdue(world)
    await pause(world, minutes=30)
    (alarm,) = await world.alarms()
    assert (alarm.status, alarm.resolution) == (AlarmStatus.RESOLVED, "OWNER_WALK")
    assert (await world.state()).reminded_at is None
    await world.wait(step=30, minutes=59)
    assert len(await world.alarms()) == 1
    await world.wait(step=30, minutes=2)
    assert [alarm.status for alarm in await world.alarms()] == ["RESOLVED", "OPEN"]


async def test_resuming_closes_the_overdue_alarm(world: World) -> None:
    await overdue(world)
    assert (await resume(world, confirm=True)).status_code == 200
    (alarm,) = await world.alarms()
    assert (alarm.status, alarm.resolution) == (AlarmStatus.RESOLVED, "OWNER_WALK")


async def test_coming_home_late_closes_the_overdue_alarm(world: World) -> None:
    await overdue(world)
    await world.walk(0, 0)
    await world.wait(seconds=5)
    assert (await world.state()).state is ARMED
    (alarm,) = await world.alarms()
    assert (alarm.status, alarm.resolution, alarm.resolved_by_id) == ("RESOLVED", "RETURNED", None)


async def test_an_overdue_alarm_cannot_leave_the_pet_unguarded(world: World) -> None:
    await overdue(world)
    for resolution in ("RETURNED", "FALSE_ALARM", "OWNER_WALK"):
        response = await act(world, "resolve", {"resolution": resolution})
        assert (response.status_code, response.json()["code"]) == (409, "pause_is_over")
    assert (await act(world, "acknowledge")).status_code == 200


async def test_the_worker_was_down_when_the_pause_ended(world: World) -> None:
    await world.walk(0, 0)
    await pause(world, minutes=30)
    world.clock.advance(hours=5)
    await asyncio.gather(walks.sweep(), walks.sweep())
    # The owner still gets the time to answer.
    assert await world.alarms() == []
    await world.wait(step=30, minutes=29)
    assert await world.alarms() == []
    world.clock.advance(minutes=2)
    await asyncio.gather(walks.sweep(), walks.sweep())
    assert len(await world.alarms()) == 1


async def test_a_pet_without_a_collar_is_not_overdue(world: World) -> None:
    await world.walk(0, 0)
    await pause(world, minutes=30)
    row = await world.db.scalar(select(DeviceAssignment))
    assert row
    row.returned_at = world.clock.time
    await world.db.commit()
    await world.wait(step=30, minutes=70)
    assert (await world.state()).state is ARMED
    assert await world.alarms() == []


async def test_a_new_perimeter_does_not_end_the_walk(world: World) -> None:
    await pause(world)
    drawn = await world.draw(radius_m=100)
    assert (drawn["state"], drawn["pause"]["reason"]) == ("PAUSED", "WALK")


async def test_everybody_sees_the_walk(world: World) -> None:
    await world.walk(0, 0)
    await pause(world, hours=2, reason="TRANSPORT")
    for headers in (world.people.as_ana, world.people.as_operator):
        response = await world.client.get("/api/live/positions", headers=headers)
        (pet,) = response.json()["pets"]
        assert pet["perimeter"]["state"] == "PAUSED"
        assert pet["perimeter"]["pause"]["reason"] == "TRANSPORT"


async def test_pausing_and_a_position_at_once(world: World) -> None:
    await world.walk(0, 200)
    world.clock.advance(seconds=10)
    await asyncio.gather(world.send(200), pause(world))
    assert (await world.state()).state is PAUSED
    assert [alarm.status for alarm in await world.alarms()] in ([], [AlarmStatus.RESOLVED])
