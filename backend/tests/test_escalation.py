"""Who hears about an alarm and when (chapter 7), with a clock that the test moves."""

import asyncio
import uuid
from datetime import timedelta
from typing import Any

import pytest
from sqlalchemy import select

from app.clock import utcnow
from app.models import (
    Alarm,
    AlarmStatus,
    AlarmType,
    AppSetting,
    Channel,
    Device,
    DutyLevel,
    DutyShift,
    EscalationStep,
    MessageStatus,
    Notification,
    OperatorTask,
    PetPositionState,
    Role,
    StepStatus,
    TaskType,
    User,
)
from app.services import collar_watch, dispatch, perimeter, walks
from app.services.messages import SMS_LENGTH, plain, sms_text
from tests.conftest import MakeUser
from tests.test_perimeter import World, world  # noqa: F401  (fixtures)
from tests.test_tracking import assign, fake, traccar  # noqa: F401  (fixtures)

PUSH, SMS, CALL = Channel.PUSH, Channel.SMS, Channel.CALL


class Watch:
    """The world of test_perimeter.py with the people around the dog."""

    def __init__(self, world: World, operator: User, admin: User) -> None:  # noqa: F811
        self.world, self.operator, self.admin = world, operator, admin
        self.db, self.client, self.clock = world.db, world.client, world.clock
        self.as_ana = world.people.as_ana
        self.as_operator = world.people.as_operator

    async def work(self) -> None:
        await perimeter.sweep()
        await walks.sweep()
        await collar_watch.sweep()
        await dispatch.sweep()

    async def wait(self, *, step: float = 10, out: bool = False, **time: float) -> None:
        """`out`: the collar keeps saying that the pet is out. Otherwise it is silent."""
        end = self.clock.time + timedelta(**time)
        while self.clock.time < end:
            self.clock.advance(seconds=step)
            if out:
                await self.world.send(200)
            await self.work()

    async def escape(self) -> Alarm:
        await self.world.walk(0, 200, 200)
        await self.work()
        return await self.alarm()

    async def alarm(self, type_: AlarmType = AlarmType.PERIMETER_EXIT) -> Alarm:
        query = select(Alarm).where(Alarm.type == type_).order_by(Alarm.opened_at.desc()).limit(1)
        row = await self.db.scalar(query, execution_options={"populate_existing": True})
        assert row is not None
        return row

    async def sent(self, channel: Channel | None = None) -> list[tuple[int, str, str]]:
        """Minutes since the first alarm, the channel and to whom."""
        begun = await self.db.scalar(select(Alarm.opened_at).order_by(Alarm.opened_at).limit(1))
        assert begun is not None
        names = {
            self.world.people.ana.user_id: "owner",
            self.operator.id: "operator",
            self.admin.id: "admin",
            None: "backup",
        }
        query = select(Notification).order_by(Notification.sent_at, Notification.created_at)
        rows = await self.db.scalars(query.execution_options(populate_existing=True))
        return sorted(
            (round((row.sent_at - begun).total_seconds() // 60), row.channel.value, name)
            for row in rows
            if channel in (None, row.channel) and (name := names.get(row.user_id, "?"))
        )

    async def ringing(self) -> Notification:
        query = select(Notification).where(Notification.status == MessageStatus.RINGING)
        rows = list(await self.db.scalars(query.order_by(Notification.sent_at.desc())))
        assert rows
        return rows[0]

    async def post(self, path: str, headers: dict[str, str], **body: object) -> Any:
        response = await self.client.post(path, json=body or None, headers=headers)
        assert response.status_code in (200, 201, 204), response.text
        return response.json() if response.content else None

    async def answer(self, call: Notification, what: str) -> None:
        await self.post(f"/api/simulation/calls/{call.id}/answer", self.as_operator, answer=what)

    async def act(self, what: str, headers: dict[str, str] | None = None) -> Any:
        alarm = await self.alarm()
        return await self.post(f"/api/alarms/{alarm.id}/{what}", headers or self.as_ana)

    async def pending(self) -> list[str]:
        query = select(EscalationStep.step).where(EscalationStep.status == StepStatus.PENDING)
        return sorted(await self.db.scalars(query))


@pytest.fixture
async def watch(world: World) -> Watch:  # noqa: F811
    db = world.db
    people = {
        user.role: user
        for user in await db.scalars(select(User).where(User.role.in_((Role.OPERATOR, Role.ADMIN))))
    }
    owner = world.people.ana
    owner.backup_contact_name, owner.backup_contact_phone = "Petar Petrović", "+381640000001"
    now = utcnow()
    db.add(
        DutyShift(
            user_id=people[Role.OPERATOR].id,
            starts_at=now - timedelta(hours=1),
            ends_at=now + timedelta(days=1),
            level=DutyLevel.PRIMARY,
        )
    )
    await db.commit()
    return Watch(world, people[Role.OPERATOR], people[Role.ADMIN])


async def test_nobody_reacts(watch: Watch) -> None:
    await watch.escape()
    assert await watch.sent() == [(0, "PUSH", "operator"), (0, "PUSH", "owner")]
    await watch.wait(step=30, out=True, minutes=120)
    assert await watch.sent(PUSH) == [
        (0, "PUSH", "operator"),
        (0, "PUSH", "owner"),
        (1, "PUSH", "operator"),
        (1, "PUSH", "owner"),
    ]
    assert await watch.sent(SMS) == [(2, "SMS", "owner"), (7, "SMS", "admin"), (7, "SMS", "backup")]
    repeated = [(17 + 10 * n, "CALL", who) for n in range(6) for who in ("admin", "owner")]
    assert await watch.sent(CALL) == [
        (2, "CALL", "owner"),
        (4, "CALL", "operator"),
        (7, "CALL", "admin"),
        (7, "CALL", "backup"),
        *repeated,
    ]
    assert (await watch.alarm()).status is AlarmStatus.OPEN


async def test_the_owner_presses_1(watch: Watch) -> None:
    await watch.escape()
    await watch.wait(minutes=2)
    call = await watch.ringing()
    assert "Pritisnite 1" in call.body
    await watch.answer(call, "CONFIRMED")
    alarm = await watch.alarm()
    assert (alarm.status, alarm.acknowledged_via) == (AlarmStatus.ACKNOWLEDGED, "CALL")
    assert alarm.acknowledged_by and alarm.acknowledged_by.id == watch.world.people.ana.user_id
    await watch.wait(minutes=12)
    assert await watch.sent(CALL) == [(2, "CALL", "owner")]


@pytest.mark.parametrize("what", ["VOICEMAIL", "NO_ANSWER"])
async def test_a_voice_mailbox_does_not_take_the_alarm_over(watch: Watch, what: str) -> None:
    await watch.escape()
    await watch.wait(minutes=2)
    await watch.answer(await watch.ringing(), what)
    await watch.wait(minutes=2)
    assert (await watch.alarm()).status is AlarmStatus.OPEN
    assert (4, "CALL", "operator") in await watch.sent(CALL)
    assert f"CALL_{what}" in await watch.world.events()


async def test_a_call_stops_ringing(watch: Watch) -> None:
    await watch.escape()
    await watch.wait(minutes=2)
    call = await watch.ringing()
    await watch.wait(minutes=1)
    await watch.db.refresh(call)
    assert call.status is MessageStatus.NO_ANSWER
    # Too late to press anything.
    await watch.answer(call, "CONFIRMED")
    assert (await watch.alarm()).status is AlarmStatus.OPEN


async def test_the_owner_takes_over_and_then_does_nothing(watch: Watch) -> None:
    await watch.escape()
    taken = await watch.act("acknowledge")
    assert (taken["status"], taken["help_offered"]) == ("ACKNOWLEDGED", False)
    # Nothing about the staff is shown to an owner.
    assert (taken["messages"], taken["next_steps"]) == ([], [])
    # Except whom to call.
    assert taken["duty"] == {"name": "Ana", "phone": "+381601234567"}
    await watch.wait(minutes=14, seconds=50)
    assert await watch.sent(CALL) == []
    await watch.wait(seconds=20)
    alarm = await watch.alarm()
    shown = await watch.client.get(f"/api/alarms/{alarm.id}", headers=watch.as_ana)
    assert shown.json()["help_offered"] is True
    await watch.wait(minutes=5)
    alarm = await watch.alarm()
    assert alarm.status is AlarmStatus.OPEN and alarm.help_needed_at
    assert (20, "CALL", "operator") in await watch.sent(CALL)
    # The operator does not answer either.
    await watch.wait(minutes=4)
    assert (23, "CALL", "admin") in await watch.sent(CALL)
    events = await watch.world.events()
    assert events.index("HELP_OFFERED") < events.index("HANDED_OVER")


async def test_the_owner_does_not_need_help(watch: Watch) -> None:
    await watch.escape()
    await watch.act("acknowledge")
    await watch.wait(out=True, minutes=16)
    answered = await watch.act("acknowledge")
    assert (answered["status"], answered["help_offered"]) == ("ACKNOWLEDGED", False)
    await watch.wait(out=True, minutes=14)
    assert await watch.sent(CALL) == []
    # And is asked again.
    await watch.wait(out=True, minutes=2)
    assert await watch.pending() == ["HAND_OVER"]


@pytest.mark.parametrize("taken_first", [True, False])
async def test_the_owner_needs_help(watch: Watch, taken_first: bool) -> None:
    await watch.escape()
    if taken_first:
        await watch.act("acknowledge")
    await watch.act("need-help")
    await watch.act("need-help")
    await watch.work()
    assert await watch.sent(CALL) == [(0, "CALL", "operator")]
    await watch.act("acknowledge", watch.as_operator)
    alarm = await watch.alarm()
    assert (alarm.status, alarm.help_needed_at) == (AlarmStatus.ACKNOWLEDGED, None)
    assert await watch.pending() == []
    # Asking again changes nothing: the operator already has it.
    await watch.act("need-help")
    assert (await watch.alarm()).status is AlarmStatus.ACKNOWLEDGED


async def test_the_pet_is_with_the_owner(watch: Watch) -> None:
    await watch.escape()
    closed = await watch.act("with-me")
    assert (closed["status"], closed["resolution"]) == ("RESOLVED", "OWNER_WALK")
    state = await watch.world.state()
    assert state.state == "PAUSED"
    assert state.planned_resume_at == watch.clock.time + timedelta(hours=1)
    assert await watch.pending() == []
    # Pressed again, for example because the first answer was lost.
    assert (await watch.act("with-me"))["status"] == "RESOLVED"
    refused = await watch.client.post(f"/api/alarms/{closed['id']}/need-help", headers=watch.as_ana)
    assert refused.json()["code"] == "alarm_closed"


async def test_the_operator_takes_over(watch: Watch) -> None:
    await watch.escape()
    await watch.act("acknowledge", watch.as_operator)
    await watch.wait(minutes=30)
    assert await watch.sent(CALL) == []
    query = select(Notification.body).where(Notification.user_id == watch.world.people.ana.user_id)
    assert "Operater Ana prati kretanje." in list(await watch.db.scalars(query))


async def test_the_backup_contact_takes_over(watch: Watch) -> None:
    await watch.escape()
    await watch.wait(minutes=7)
    query = select(Notification).where(
        Notification.status == MessageStatus.RINGING, Notification.user_id.is_(None)
    )
    call = (await watch.db.scalars(query)).one()
    await watch.answer(call, "CONFIRMED")
    alarm = await watch.alarm()
    assert (alarm.acknowledged_by, alarm.acknowledged_contact) == (None, "Petar Petrović")
    pushes = [who for minute, _, who in await watch.sent(PUSH) if minute == 7]
    assert pushes == ["operator", "owner"]
    # The same rule as for the owner.
    await watch.wait(minutes=16)
    assert await watch.pending() == ["HAND_OVER"]


async def test_the_pet_returns(watch: Watch) -> None:
    await watch.escape()
    await watch.wait(minutes=8)
    before = len(await watch.sent())
    await watch.world.walk(0, 0)
    assert await watch.pending() == []
    query = select(Notification).order_by(Notification.sent_at.desc(), Notification.channel)
    last = [(row.channel, row.recipient, row.title) for row in await watch.db.scalars(query)][:4]
    assert {title for *_, title in last} == {"Reks se vratio"}
    # Everybody who was told, and the one without the app by SMS.
    assert sorted(channel for channel, *_ in last) == [PUSH, PUSH, PUSH, SMS]
    await watch.wait(minutes=9)
    assert len(await watch.sent()) == before + 4


async def test_leaving_again_starts_from_the_beginning(watch: Watch) -> None:
    await watch.escape()
    await watch.act("acknowledge")
    await watch.world.walk(0, 0)
    await watch.wait(minutes=1)
    await watch.world.walk(200, 200)
    alarm = await watch.alarm()
    assert (alarm.status, alarm.acknowledged_by) == (AlarmStatus.OPEN, None)
    await watch.wait(minutes=2)
    assert [who for *_, who in await watch.sent(CALL)] == ["owner"]


async def test_nobody_is_on_duty(watch: Watch) -> None:
    shift = (await watch.db.scalars(select(DutyShift))).one()
    await watch.db.delete(shift)
    await watch.db.commit()
    await watch.escape()
    await watch.wait(minutes=4)
    assert await watch.sent(PUSH) == [
        (0, "PUSH", "admin"),
        (0, "PUSH", "owner"),
        (1, "PUSH", "admin"),
        (1, "PUSH", "owner"),
    ]
    assert await watch.sent(CALL) == [(2, "CALL", "owner"), (4, "CALL", "admin")]


async def test_the_backup_shift_steps_in(watch: Watch) -> None:
    shift = (await watch.db.scalars(select(DutyShift))).one()
    shift.level = DutyLevel.BACKUP
    await watch.db.commit()
    await watch.escape()
    assert (0, "PUSH", "operator") in await watch.sent()


async def test_push_is_off(watch: Watch) -> None:
    changed = await watch.client.patch(
        "/api/me/notifications", json={"push_enabled": False}, headers=watch.as_ana
    )
    assert changed.json()["push_enabled"] is False
    await watch.escape()
    await watch.work()
    assert await watch.sent() == [
        (0, "CALL", "owner"),
        (0, "PUSH", "operator"),
        (0, "SMS", "owner"),
    ]
    # The step at +2 min was that call.
    await watch.wait(minutes=3)
    assert [who for *_, who in await watch.sent(CALL)] == ["owner"]


async def test_a_restart_neither_skips_nor_repeats(watch: Watch) -> None:
    await watch.escape()
    await watch.wait(minutes=1)
    before = await watch.sent()
    # Nobody works for 5 minutes, and then two workers start together.
    watch.clock.advance(minutes=5)
    await asyncio.gather(dispatch.sweep(), dispatch.sweep())
    added = [row for row in await watch.sent() if row not in before]
    assert added == [(6, "CALL", "operator"), (6, "CALL", "owner"), (6, "SMS", "owner")]
    # After a very long outage the phone does not ring six times in a row.
    watch.clock.advance(hours=3)
    await dispatch.sweep()
    assert not [row for row in await watch.sent(CALL) if row[0] > 100 and row[2] == "owner"]


async def test_reported_as_lost(watch: Watch) -> None:
    await watch.world.walk(0)
    await watch.post(f"/api/pets/{watch.world.pet_id}/lost-report", watch.as_ana, kind="LOST")
    await watch.work()
    await watch.wait(minutes=28)
    assert await watch.sent(CALL) == [(0, "CALL", "operator"), (5, "CALL", "admin")]
    assert "owner" not in [who for *_, who in await watch.sent()]


async def test_a_silent_collar(watch: Watch) -> None:
    await watch.world.walk(0)
    await watch.wait(step=60, minutes=29)
    assert await watch.world.alarms() == []
    await watch.wait(step=30, minutes=17)
    alarm = await watch.alarm(AlarmType.DEVICE_OFFLINE)
    assert alarm.severity == "HIGH"
    assert await watch.sent() == [
        (0, "PUSH", "operator"),
        (0, "PUSH", "owner"),
        (15, "SMS", "owner"),
    ]
    # Closed by hand: the same silence is not a new alarm.
    await watch.post(f"/api/alarms/{alarm.id}/resolve", watch.as_operator, resolution="OTHER")
    await watch.wait(step=60, minutes=5)
    assert len(await watch.world.alarms()) == 1
    # It reports, and later goes silent again.
    await watch.world.walk(0)
    await watch.wait(step=60, minutes=32)
    assert len(await watch.world.alarms()) == 2
    await watch.world.walk(0)
    await watch.work()
    assert {alarm.status for alarm in await watch.world.alarms()} == {AlarmStatus.RESOLVED}


async def test_a_silent_collar_of_a_pet_that_is_out(watch: Watch) -> None:
    await watch.escape()
    await watch.act("acknowledge", watch.as_operator)
    await watch.wait(step=60, minutes=36)
    alarm = await watch.alarm(AlarmType.DEVICE_OFFLINE)
    assert alarm.severity == "CRITICAL"
    assert [who for *_, who in await watch.sent(CALL)] == ["owner", "operator"]


async def test_a_weak_battery(watch: Watch) -> None:
    async def report(percent: float) -> None:
        watch.clock.advance(seconds=10)
        attributes = {"batteryLevel": percent}
        await watch.world.send(0, attributes=attributes)
        await watch.work()

    for percent in (21, 19, 20, 19, 12):
        await report(percent)
    alarm = await watch.alarm(AlarmType.LOW_BATTERY)
    assert (alarm.severity, alarm.details["battery_percent"]) == ("MEDIUM", 19)
    assert await watch.sent() == [(0, "PUSH", "owner")]
    await watch.post(f"/api/alarms/{alarm.id}/acknowledge", watch.as_ana)
    for percent in (9, 8, 9):
        await report(percent)
    alarm = await watch.alarm(AlarmType.LOW_BATTERY)
    assert (alarm.severity, alarm.status) == ("HIGH", AlarmStatus.OPEN)
    assert [channel for _, channel, _ in await watch.sent()] == ["PUSH", "PUSH", "SMS"]
    task = (await watch.db.scalars(select(OperatorTask))).one()
    assert task.type is TaskType.LOW_BATTERY
    tasks = await watch.client.get("/api/tasks", headers=watch.as_operator)
    assert tasks.json()["items"][0]["changes"] == []
    await report(90)
    assert (await watch.alarm(AlarmType.LOW_BATTERY)).status is AlarmStatus.RESOLVED
    device = (await watch.db.scalars(select(Device))).one()
    await watch.db.refresh(device)
    assert device.battery_told is None


async def test_the_times_can_be_changed(watch: Watch) -> None:
    watch.db.add(AppSetting(key="escalation.owner_call_minutes", value=1))
    await watch.db.commit()
    await watch.escape()
    await watch.wait(minutes=1)
    assert await watch.sent(CALL) == [(1, "CALL", "owner")]


async def test_pausing_is_confirmed_to_the_owner(watch: Watch) -> None:
    await watch.world.walk(0)
    until = (watch.clock.time + timedelta(minutes=30)).isoformat()
    await watch.post(f"{watch.world.url}/pause", watch.as_operator, reason="WALK", resume_at=until)
    shown = (await watch.client.get("/api/me/messages", headers=watch.as_ana)).json()
    assert [row["title"] for row in shown] == ["Reks: Perimetar je pauziran"]


async def test_an_outside_state_without_an_alarm_is_impossible(watch: Watch) -> None:
    """Taking over from the call and from the app at the same time: the first one keeps it."""
    await watch.escape()
    await watch.wait(minutes=2)
    call = await watch.ringing()
    await watch.act("acknowledge", watch.as_operator)
    await watch.answer(call, "CONFIRMED")
    alarm = await watch.alarm()
    assert alarm.acknowledged_by and alarm.acknowledged_by.id == watch.operator.id
    assert (await watch.world.state()).pet_position_state is PetPositionState.OUTSIDE


# --- messages --------------------------------------------------------------


def test_sms_fits_into_one_message() -> None:
    assert plain("Žuća, Đina i Čupko: šetnja") == "Zuca, Djina i Cupko: setnja"
    text = sms_text("Žuća " * 60, uuid.uuid4())
    assert len(text) <= SMS_LENGTH and text.isascii()
    assert "pettracker://alarm/" in text


async def test_messages_belong_to_one_user(watch: Watch) -> None:
    await watch.escape()
    await watch.wait(minutes=2)
    call = await watch.ringing()
    as_nikola = watch.world.people.as_nikola
    foreign = await watch.client.post(
        f"/api/simulation/calls/{call.id}/answer", json={"answer": "CONFIRMED"}, headers=as_nikola
    )
    assert foreign.status_code == 404
    assert (await watch.client.get("/api/me/messages", headers=as_nikola)).json() == []
    mine = (await watch.client.get("/api/me/messages", headers=watch.as_ana)).json()
    assert [row["channel"] for row in mine] == ["CALL", "PUSH", "PUSH"]
    push = mine[1]["id"]
    foreign = await watch.client.post(f"/api/me/messages/{push}/close", headers=as_nikola)
    assert foreign.status_code == 404
    await watch.post(f"/api/me/messages/{push}/close", watch.as_ana)
    assert len((await watch.client.get("/api/me/messages", headers=watch.as_ana)).json()) == 2


async def test_test_alarm(watch: Watch) -> None:
    sent = await watch.post("/api/me/test-alarm", watch.as_ana)
    assert sent["last_test_alarm_at"]
    (row,) = (await watch.client.get("/api/me/messages", headers=watch.as_ana)).json()
    assert (row["title"], row["is_loud"], row["alarm_id"]) == ("Probni alarm", True, None)


# --- duty ------------------------------------------------------------------


async def test_shifts(watch: Watch, make_user: MakeUser) -> None:
    as_admin, now = watch.world.people.as_admin, utcnow()
    other = await make_user(Role.OPERATOR, email="drugi@example.com")

    def body(start: float, end: float, user: User = other) -> dict[str, str]:
        return {
            "user_id": str(user.id),
            "starts_at": (now + timedelta(hours=start)).isoformat(),
            "ends_at": (now + timedelta(hours=end)).isoformat(),
            "level": "PRIMARY",
        }

    listed = (await watch.client.get("/api/duty-shifts", headers=as_admin)).json()
    assert len(listed["shifts"]) == 1
    # The operator covers one day, and the rest of the week is empty.
    (gap,) = listed["gaps"]
    assert gap["starts_at"].startswith(f"{now + timedelta(days=1):%Y-%m-%dT%H:%M}")

    created = await watch.post("/api/duty-shifts", as_admin, **body(30, 190))
    listed = (await watch.client.get("/api/duty-shifts", headers=as_admin)).json()
    assert len(listed["gaps"]) == 1
    for wrong, code in (
        (body(5, 5), "validation_error"),
        (body(-9, -1), "validation_error"),
        (body(300, 600), "validation_error"),
        (body(100, 110), "shift_overlap"),
        (body(1, 2, watch.world.people.ana.user), "validation_error"),
    ):
        refused = await watch.client.post("/api/duty-shifts", json=wrong, headers=as_admin)
        assert refused.json()["code"] == code
    url = f"/api/duty-shifts/{created['id']}"
    moved = await watch.client.put(url, json=body(24, 190), headers=as_admin)
    assert moved.status_code == 200, moved.text
    assert (await watch.client.get("/api/duty-shifts", headers=as_admin)).json()["gaps"] == []
    # An operator sees only their own, and changes nothing. An owner sees nothing.
    own = (await watch.client.get("/api/duty-shifts", headers=watch.as_operator)).json()
    assert ([s["user"]["id"] for s in own["shifts"]], own["gaps"]) == ([str(watch.operator.id)], [])
    for headers, method in ((watch.as_operator, "DELETE"), (watch.as_ana, "DELETE")):
        assert (await watch.client.request(method, url, headers=headers)).status_code == 403
    assert (await watch.client.get("/api/duty-shifts", headers=watch.as_ana)).status_code == 403
    assert (await watch.client.delete(url, headers=as_admin)).status_code == 204


async def test_what_waits_comes_first(watch: Watch) -> None:
    async def order() -> list[str]:
        response = await watch.client.get("/api/alarms", headers=watch.as_operator)
        return [item["type"] for item in response.json()["items"]]

    await watch.escape()
    await watch.world.send(200, attributes={"batteryLevel": 15})
    watch.clock.advance(seconds=10)
    await watch.work()
    assert await order() == ["PERIMETER_EXIT", "LOW_BATTERY"]
    await watch.act("acknowledge", watch.as_operator)
    assert await order() == ["LOW_BATTERY", "PERIMETER_EXIT"]
