"""How the pet moves in each scenario of chapter 10 of the specification.

A scenario is a list of what the collar sends, in the order of sending. Everything is counted
from the pet's home, in meters and seconds, so the same scenario works for every collar.

The expected results that mention alarms are checked in backend/tests/test_perimeter.py. The
demo perimeters are circles of 60 m around the home.
"""

import math
import random
from collections.abc import Callable
from dataclasses import dataclass, replace

# The edge of the demo perimeter.
EDGE_M = 60


@dataclass(frozen=True)
class Fix:
    """One message. `at` is when the place was measured, `sent` when the collar sends it."""

    at: float
    east: float
    north: float
    sent: float
    speed_ms: float = 0
    accuracy: float = 8
    battery: int = 80
    # The collar says that somebody took it off.
    removed: bool = False


Path = list[tuple[float, float, float]]


def _follow(
    path: Path, every: float, rng: random.Random, *, noise: float = 3, start: float = 0
) -> list[Fix]:
    """Walk along `path`, a list of (minute, east, north), sending every `every` seconds."""
    fixes: list[Fix] = []
    at = start
    while at <= path[-1][0] * 60:
        before = max((p for p in path if p[0] * 60 <= at), key=lambda p: p[0])
        after = min((p for p in path if p[0] * 60 >= at), key=lambda p: p[0])
        length = (after[0] - before[0]) * 60
        part = (at - before[0] * 60) / length if length else 0
        east = before[1] + (after[1] - before[1]) * part
        north = before[2] + (after[2] - before[2]) * part
        moved = math.dist(before[1:], after[1:])
        fixes.append(
            Fix(
                at=at,
                sent=at,
                east=east + rng.gauss(0, noise),
                north=north + rng.gauss(0, noise),
                speed_ms=moved / length if length else 0,
                accuracy=round(rng.uniform(5, 12), 1),
            )
        )
        at += every
    return fixes


# Around the yard, well inside.
_YARD: Path = [(0, 0, 0), (2, 20, 10), (4, 10, 25), (6, -20, 15), (8, -15, -20), (10, 0, 0)]
# Through the streets and back.
_AWAY: Path = [(3, 60, 20), (6, 220, 60), (10, 380, 180), (14, 300, 340), (18, 120, 260)]


def inside(every: float, rng: random.Random) -> list[Fix]:
    return _follow(_YARD, every, rng)


def jitter(every: float, rng: random.Random) -> list[Fix]:
    """Lies near the edge while GPS puts it up to 25 m over it, with a poor accuracy."""
    return [
        replace(
            fix,
            east=EDGE_M - 10 + (rng.uniform(10, 34) if index % 3 == 1 else rng.uniform(-15, 5)),
            north=rng.uniform(-5, 5),
            accuracy=round(rng.uniform(25, 40), 1),
        )
        for index, fix in enumerate(_follow([(0, 0, 0), (10, 0, 0)], every, rng))
    ]


def single_spike(every: float, rng: random.Random) -> list[Fix]:
    fixes = _follow(_YARD, every, rng)
    middle = len(fixes) // 2
    fixes[middle] = replace(fixes[middle], east=300, north=0)
    return fixes


def escape(every: float, rng: random.Random) -> list[Fix]:
    return _follow([(0, 0, 0), (2, 20, 5), *_AWAY], every, rng)


def escape_signal_lost(every: float, rng: random.Random) -> list[Fix]:
    fixes = _follow([(0, 0, 0), (3, 15, 10)], every, rng)
    last = fixes[-1]
    gone = replace(last, at=last.at + every, sent=last.at + every, east=160, north=40, speed_ms=3)
    return [*fixes, gone]


def walk(every: float, rng: random.Random) -> list[Fix]:
    return _follow([(0, 0, 0), (1, 10, 5), *_AWAY, (22, 20, 10), (25, 0, 0)], every, rng)


def walk_overdue(every: float, rng: random.Random) -> list[Fix]:
    return _follow([(0, 0, 0), (1, 10, 5), *_AWAY, (40, 140, 240)], every, rng)


def offline(every: float, rng: random.Random) -> list[Fix]:
    return _follow([(0, 0, 0), (3, 15, 10)], every, rng)


def low_battery(every: float, rng: random.Random) -> list[Fix]:
    """From 24% down to 8%, passing both limits."""
    fixes = _follow(_YARD, every, rng)
    last = max(len(fixes) - 1, 1)
    return [replace(fix, battery=round(24 - 16 * i / last)) for i, fix in enumerate(fixes)]


def late_batch(every: float, rng: random.Random) -> list[Fix]:
    """No signal in the middle of the way: those positions come at the end, mixed up."""
    fixes = _follow([(0, 0, 0), (2, 20, 5), *_AWAY], every, rng)
    third = len(fixes) // 3
    late = [replace(fix, sent=fixes[-1].at) for fix in fixes[third : 2 * third]]
    rng.shuffle(late)
    # One of them twice, as real devices do.
    return [*fixes[:third], *fixes[2 * third :], *late, *late[:1]]


def escape_return(every: float, rng: random.Random) -> list[Fix]:
    return _follow([(0, 0, 0), (2, 20, 5), *_AWAY, (22, 20, 10), (35, 0, 0)], every, rng)


def collar_removed(every: float, rng: random.Random) -> list[Fix]:
    """In the yard. In the middle somebody takes the collar off, and it stays where it is."""
    fixes = _follow(_YARD, every, rng)
    middle = len(fixes) // 2
    off = fixes[middle]
    lies = [
        replace(fix, east=off.east, north=off.north, speed_ms=0, removed=index == 0)
        for index, fix in enumerate(fixes[middle:])
    ]
    return [*fixes[:middle], *lies]


# `walk_forgotten` moves like `walk`. The difference is what the owner presses in the app.
SCENARIOS: dict[str, Callable[[float, random.Random], list[Fix]]] = {
    "inside": inside,
    "jitter": jitter,
    "single_spike": single_spike,
    "escape": escape,
    "escape_signal_lost": escape_signal_lost,
    "walk": walk,
    "walk_forgotten": walk,
    "walk_overdue": walk_overdue,
    "offline": offline,
    "low_battery": low_battery,
    "late_batch": late_batch,
    "escape_return": escape_return,
    # Not in chapter 10, but COLLAR_REMOVED is in 7.1.
    "collar_removed": collar_removed,
}


def scenario_from(name: str, every: float, seed: int, *, after: float) -> list[Fix]:
    """The rest of the same way, when the collar is told to send more or less often."""
    fixes = SCENARIOS[name](every, random.Random(seed))  # noqa: S311
    return [fix for fix in fixes if fix.sent > after]
