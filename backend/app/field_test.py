"""What the trial of a real collar showed (chapter 13, phase 8). Changes nothing.

python -m app.field_test IMEI                          the last 14 days
python -m app.field_test IMEI --exits < izlasci.txt    compared with what really happened

A line of the file is one real exit, in local time: 2027-01-10 08:00 08:20
Exits during a walk (a paused perimeter) do not belong in it. See docs/OGRLICA.md.
"""

import argparse
import asyncio
import re
import statistics
import sys
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from itertools import pairwise

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import LOCAL_ZONE, utcnow
from app.db import SessionLocal, engine
from app.models import (
    Alarm,
    AlarmEvent,
    AlarmEventType,
    AlarmResolution,
    AlarmType,
    Device,
    DeviceAssignment,
    Perimeter,
    PerimeterMode,
    PerimeterStateLog,
    PetPositionState,
    Position,
)
from app.services.perimeter import (
    Rules,
    Standing,
    classify,
    load_rules,
    next_standing,
    suspect_limit,
)
from app.services.traccar import TraccarPosition
from app.services.tracking import says_removed

# An alarm belongs to an exit from a little before it, because watches differ, to a little after.
_EARLY, _LATE = timedelta(minutes=1), timedelta(minutes=5)
_BUFFERS_M = (5, 10, 15, 20, 30, 40)
_TYPES = {
    AlarmType.PERIMETER_EXIT: "Izlazak iz perimetra",
    AlarmType.COLLAR_REMOVED: "Skinuta ogrlica",
    AlarmType.DEVICE_OFFLINE: "Ogrlica bez veze",
    AlarmType.LOW_BATTERY: "Slaba baterija",
    AlarmType.WALK_OVERDUE: "Šetnja traje predugo",
    AlarmType.PET_REPORTED_LOST: "Prijavljen nestanak",
}

Exit = tuple[datetime, datetime]


@dataclass(frozen=True)
class Seen:
    """A GPS position, and how far from the perimeter of that time it was."""

    at: datetime
    distance_m: float
    accuracy_m: float | None
    # The perimeter was paused.
    quiet: bool


@dataclass(frozen=True)
class Score:
    # For each real exit, the time until the alarm. Empty: it was missed.
    delays: list[timedelta | None]
    false: int

    @property
    def found(self) -> int:
        return sum(delay is not None for delay in self.delays)


def read_exits(text: str) -> list[Exit]:
    exits = []
    for number, line in enumerate(text.splitlines(), start=1):
        line = line.split("#")[0].strip()
        if not line:
            continue
        match = re.fullmatch(r"(\d{4}-\d\d-\d\d) (\d\d:\d\d)[ -]+(\d\d:\d\d)", line)
        try:
            if match is None:
                raise ValueError
            start, end = (
                datetime.fromisoformat(f"{match[1]} {clock}").replace(tzinfo=LOCAL_ZONE)
                for clock in (match[2], match[3])
            )
        except ValueError:
            raise SystemExit(f"Red {number} treba da bude kao: 2027-01-10 08:00 08:20") from None
        if end <= start:
            end += timedelta(days=1)
        exits.append((start, end))
    return exits


def score(exits: Sequence[Exit], alarms: Sequence[datetime]) -> Score:
    left = sorted(alarms)
    delays: list[timedelta | None] = []
    for start, end in sorted(exits):
        mine = [at for at in left if start - _EARLY <= at <= end + _LATE]
        delays.append(max(mine[0] - start, timedelta()) if mine else None)
        left = [at for at in left if at not in mine]
    return Score(delays, len(left))


def replay(seen: Sequence[Seen], buffer_m: float, rules: Rules, limit: timedelta) -> list[datetime]:
    """When people would be told about an exit with this tolerance, by the same rules as live."""
    now = Standing(PetPositionState.UNKNOWN)
    since: datetime | None = None
    exits = []
    for item in seen:
        if since and item.at - since > limit:
            exits.append(since + limit)
            now, since = Standing(PetPositionState.OUTSIDE, now.outside), None
        vote = classify(item.distance_m, item.accuracy_m, buffer_m, rules)
        after = next_standing(now, vote, quiet=item.quiet)
        if after.position is PetPositionState.SUSPECT:
            since = since or item.at
        else:
            since = None
            left = after.position is PetPositionState.OUTSIDE and now.position is not after.position
            if left and not item.quiet:
                exits.append(item.at)
        now = after
    return exits


def _usual_and_most(values: Sequence[float]) -> tuple[float, float]:
    """The middle one, and the one that 95% do not pass."""
    ordered = sorted(values)
    return statistics.median(ordered), ordered[min(len(ordered) - 1, int(len(ordered) * 0.95))]


def _time(moment: datetime) -> str:
    return f"{moment.astimezone(LOCAL_ZONE):%d.%m. %H:%M}"


def _long(length: timedelta) -> str:
    seconds = round(length.total_seconds())
    if seconds < 90:
        return f"{seconds} s"
    return f"{seconds // 60} min" if seconds < 7200 else f"{seconds / 3600:.1f} h".replace(".", ",")


async def _seen(db: AsyncSession, device: Device, pet_id: object, since: datetime) -> list[Seen]:
    drawn = (
        select(Perimeter.geom)
        .where(Perimeter.pet_id == Position.pet_id, Perimeter.created_at <= Position.fix_time)
        .order_by(Perimeter.created_at.desc())
        .limit(1)
        .correlate(Position)
        .scalar_subquery()
    )
    distance = func.ST_Distance(drawn, Position.location)
    rows = await db.execute(
        select(Position.fix_time, distance, Position.accuracy_m)
        .where(
            Position.device_id == device.id,
            Position.pet_id == pet_id,
            Position.fix_time >= since,
            Position.is_gps_valid,
        )
        .order_by(Position.fix_time)
    )
    changes = list(
        await db.scalars(
            select(PerimeterStateLog)
            .where(PerimeterStateLog.pet_id == pet_id)
            .order_by(PerimeterStateLog.at)
        )
    )
    mode = changes[0].from_state if changes else PerimeterMode.ARMED
    result = []
    for at, distance_m, accuracy_m in rows:
        while changes and changes[0].at <= at:
            mode = changes.pop(0).to_state
        if distance_m is not None:
            result.append(Seen(at, distance_m, accuracy_m, mode is PerimeterMode.PAUSED))
    return result


def _reporting(device: Device, rows: Sequence[Position], rules: Rules) -> list[str]:
    exact = [row for row in rows if row.is_gps_valid]
    lines = [f"Primljeno lokacija: {len(rows)}, sa GPS-om {len(exact) / len(rows):.0%}"]
    times = [row.fix_time for row in rows]
    gaps = sorted(
        ((after - before, before) for before, after in pairwise(times)),
        reverse=True,
    )
    if gaps:
        usual, most = _usual_and_most([gap.total_seconds() for gap, _ in gaps])
        entered = f"{device.report_interval_s} s" if device.report_interval_s else "prazno"
        lines.append(
            f"Razmak između lokacija: obično {usual:.0f} s, 95% do {most:.0f} s "
            f"(na panelu upisano: {entered})"
        )
        longest = ", ".join(f"{_long(gap)} od {_time(at)}" for gap, at in gaps[:3])
        lines.append(f"Najduži prekidi: {longest}")
    late = [(row.received_at - row.fix_time).total_seconds() for row in rows]
    lines.append(
        "Kašnjenje do servera: obično {:.0f} s, 95% do {:.0f} s".format(*_usual_and_most(late))
    )
    known = [row.accuracy_m for row in exact if row.accuracy_m]
    if known:
        lines.append(
            "Greška po ogrlici: obično {:.0f} m, 95% do {:.0f} m".format(*_usual_and_most(known))
        )
    else:
        lines.append(f"Ogrlica ne javlja tačnost, pa se računa {rules.unknown_accuracy_m:g} m")
    levels = [row.battery_percent for row in rows if row.battery_percent is not None]
    days = (times[-1] - times[0]) / timedelta(days=1)
    if levels and days >= 0.5:
        used, lowest = 0, levels[0]
        for level in levels:
            if level >= lowest + 5:
                # Charged. A smaller rise is only a reading that jumps.
                lowest = level
            elif level < lowest:
                used, lowest = used + lowest - level, level
        lines.append(f"Baterija: troši oko {used / days:.0f}% dnevno, sada {levels[-1]}%")
    return lines


async def report(imei: str, days: float, exits: list[Exit] | None) -> str:
    async with SessionLocal() as db:
        device = await db.scalar(select(Device).where(Device.imei == imei))
        worn = device and await db.scalar(
            select(DeviceAssignment).where(
                DeviceAssignment.device_id == device.id, DeviceAssignment.returned_at.is_(None)
            )
        )
        if not device or not worn:
            raise SystemExit("Nema zadužene ogrlice sa ovim IMEI brojem.")
        rules = await load_rules(db)
        now = utcnow()
        since = max(now - timedelta(days=days), worn.assigned_at)
        rows = list(
            await db.scalars(
                select(Position)
                .where(
                    Position.device_id == device.id,
                    Position.pet_id == worn.pet_id,
                    Position.fix_time >= since,
                )
                .order_by(Position.fix_time)
            )
        )
        if not rows:
            raise SystemExit("Ova ogrlica u tom periodu nije poslala nijednu lokaciju.")
        found = list(
            await db.scalars(
                select(Alarm)
                .where(Alarm.pet_id == worn.pet_id, Alarm.opened_at >= since)
                .order_by(Alarm.opened_at)
            )
        )
        # Also when the pet left again while the alarm was open: people were told again.
        told = list(
            await db.scalars(
                select(AlarmEvent.at)
                .join(Alarm)
                .where(
                    Alarm.pet_id == worn.pet_id,
                    Alarm.type == AlarmType.PERIMETER_EXIT,
                    AlarmEvent.type.in_((AlarmEventType.OPENED, AlarmEventType.LEFT_AGAIN)),
                    AlarmEvent.at >= since,
                )
            )
        )
        drawn = await db.scalar(
            select(Perimeter).where(Perimeter.pet_id == worn.pet_id, Perimeter.is_current)
        )
        seen = await _seen(db, device, worn.pet_id, since)
        name = worn.pet.name

    lines = [f"Proba ogrlice {imei}, {name}", f"Od {_time(since)} do {_time(now)}", ""]
    lines += ["JAVLJANJE", *_reporting(device, rows, rules), "", "ALARMI"]
    counts = Counter(alarm.type for alarm in found)
    lines += [f"{_TYPES[type_]}: {count}" for type_, count in counts.items()] or ["Nijedan"]
    wrong = sum(alarm.resolution is AlarmResolution.FALSE_ALARM for alarm in found)
    lines.append(f"Zatvoreno kao lažni alarm: {wrong}")
    removed = any(says_removed(TraccarPosition.model_validate(row.raw)) for row in rows)
    if removed and not device.supports_tamper_alarm:
        lines.append(
            "PAŽNJA: ogrlica javlja da je skinuta, ali na panelu piše da to ne ume, "
            "pa se alarm ne otvara."
        )

    if exits is not None:
        exits = [item for item in exits if item[0] >= since]
        result = score(exits, told)
        missed = len(exits) - result.found
        lines += [
            "",
            "POREĐENJE SA UPISANIM IZLASCIMA",
            f"Izlazaka {len(exits)}, otkriveno {result.found}, propušteno {missed}, "
            f"lažnih alarma {result.false}",
        ]
        for (start, _), delay in zip(sorted(exits), result.delays, strict=True):
            what = "PROPUŠTEN" if delay is None else f"alarm posle {_long(delay)}"
            lines.append(f"{_time(start)}: {what}")

    if drawn:
        limit = suspect_limit(device, rules)
        lines += ["", f"DA JE TOLERANCIJA BILA DRUGAČIJA (sada {drawn.buffer_m:g} m)"]
        for buffer_m in sorted({*_BUFFERS_M, drawn.buffer_m}):
            alarms = replay(seen, buffer_m, rules, limit)
            line = f"{buffer_m:g} m: javljeno {len(alarms)} puta"
            if exits is not None:
                result = score(exits, alarms)
                line += f", otkriveno {result.found} od {len(exits)}, lažnih {result.false}"
            lines.append(line)
    return "\n".join(lines)


async def _main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.field_test")
    parser.add_argument("imei")
    parser.add_argument("--days", type=float, default=14)
    parser.add_argument("--exits", action="store_true", help="read the real exits from the input")
    args = parser.parse_args()
    exits = read_exits(sys.stdin.read()) if args.exits else None
    print(await report(args.imei, args.days, exits))
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(_main())
