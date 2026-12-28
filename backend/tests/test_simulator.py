"""The simulator is what the whole system is tested with, so it is tested too."""

import random
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[2] / "tools"))

from simulator.__main__ import HOMES, message, place
from simulator.scenarios import EDGE_M, SCENARIOS, Fix

NAMES = [
    *("inside", "jitter", "single_spike", "escape", "escape_signal_lost", "walk"),
    *("walk_forgotten", "walk_overdue", "offline", "low_battery", "late_batch", "escape_return"),
]


def run(name: str) -> list[Fix]:
    return SCENARIOS[name](10, random.Random(1))  # noqa: S311


def away(fix: Fix) -> float:
    return (fix.east**2 + fix.north**2) ** 0.5


def test_every_scenario_of_the_specification_exists() -> None:
    # COLLAR_REMOVED is from chapter 7.1.
    assert list(SCENARIOS) == [*NAMES, "collar_removed"]


@pytest.mark.parametrize("name", NAMES)
def test_scenarios_can_be_repeated_and_never_run_backwards(name: str) -> None:
    fixes = run(name)
    assert fixes == run(name)
    assert all(fix.sent >= fix.at >= 0 for fix in fixes)
    assert [fix.sent for fix in fixes] == sorted(fix.sent for fix in fixes)


def test_where_the_pet_goes() -> None:
    assert max(map(away, run("inside"))) < EDGE_M
    assert EDGE_M < max(map(away, run("jitter"))) <= EDGE_M + 25
    assert [fix.east for fix in run("single_spike") if away(fix) > EDGE_M] == [300]
    assert away(run("escape")[-1]) > EDGE_M
    assert [away(fix) > EDGE_M for fix in run("escape_signal_lost")][-2:] == [False, True]
    for name in ("walk", "walk_forgotten", "escape_return"):
        assert max(map(away, run(name))) > EDGE_M > away(run(name)[-1])
    assert away(run("walk_overdue")[-1]) > EDGE_M
    levels = [fix.battery for fix in run("low_battery")]
    assert levels == sorted(levels, reverse=True)
    assert levels[0] > 20 and levels[-1] < 10


def test_a_late_batch_is_mixed_up_and_has_a_repeated_position() -> None:
    times = [fix.at for fix in run("late_batch")]
    assert times != sorted(times)
    assert len(times) == len(set(times)) + 1


def test_the_message_for_traccar() -> None:
    imei = "000000000000001"
    fix = Fix(at=5, sent=5, east=100, north=-100, speed_ms=1)
    lat, lon = place(HOMES[imei], fix)
    assert (HOMES[imei][0] - lat) * 111_320 == pytest.approx(100)
    sent = message(imei, HOMES[imei], fix, 1_000_000.4)
    assert (sent["timestamp"], sent["speed"], sent["lat"]) == ("1000005", "1.94", f"{lat:.6f}")
    assert float(sent["lon"]) == pytest.approx(lon, abs=1e-6)
