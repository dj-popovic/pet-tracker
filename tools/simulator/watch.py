"""Plays a real collar: the "watch" protocol over TCP, https://www.traccar.org/protocols/.

Unlike OsmAnd it is a connection that stays open, so the collar also receives commands: how often
to send (UPLOAD) and to send at once (CR). Message layout from Traccar 6.9.1, WatchProtocolDecoder.
"""

import random
import re
import socket
import sys
import time
from datetime import UTC, datetime

from .scenarios import SCENARIOS, Fix, scenario_from

LOW_BATTERY, REMOVED = 1 << 17, 1 << 20
_FRAME = re.compile(rb"\[[^*\]]*\*[^*\]]*\*(?:[0-9A-Fa-f]{4}\*)?[0-9A-Fa-f]{4}\*([^\]]*)\]")


def frame(tracker_id: str, content: str) -> bytes:
    return f"[3G*{tracker_id}*{len(content):04X}*{content}]".encode("ascii")


def commands(buffer: bytes) -> tuple[list[str], bytes]:
    """Whole messages of the server, and what is left of the last one."""
    found = list(_FRAME.finditer(buffer))
    rest = buffer[found[-1].end() :] if found else buffer
    return [match[1].decode("ascii", "replace") for match in found], rest


def place_message(place: tuple[float, float], fix: Fix, moment: float) -> str:
    """AL is an alarm, UD an ordinary place."""
    lat, lon = place
    status = REMOVED if fix.removed else 0
    values = [
        "AL" if fix.removed else "UD",
        datetime.fromtimestamp(moment, UTC).strftime("%d%m%y,%H%M%S"),
        "A",
        f"{abs(lat):.6f},{'N' if lat >= 0 else 'S'}",
        f"{abs(lon):.6f},{'E' if lon >= 0 else 'W'}",
        # km/h, direction, height, satellites, signal, battery, steps, rolls.
        f"{fix.speed_ms * 3.6:.2f},0.0,80.0,9,80,{fix.battery},0,0",
        f"{status:08X}",
        # One cell tower and no Wi-Fi.
        "1,1,220,3,1234,5678,120,0",
    ]
    return ",".join(values)


class Collar:
    """One connection. `clock` is in seconds of the scenario, which `speed` makes shorter."""

    def __init__(self, address: tuple[str, int], tracker_id: str) -> None:
        self._id = tracker_id
        self._socket = socket.create_connection(address, timeout=10)
        self._buffer = b""

    def send(self, content: str) -> None:
        self._socket.sendall(frame(self._id, content))

    def receive(self, seconds: float) -> list[str]:
        """Waits at most that long. Answers to our own messages are not commands."""
        self._socket.settimeout(max(seconds, 0.001))
        try:
            data = self._socket.recv(4096)
        except TimeoutError:
            return []
        if not data:
            raise ConnectionError("Traccar closed the connection")
        found, self._buffer = commands(self._buffer + data)
        return [text for text in found if text not in ("LK", "AL")]

    def close(self) -> None:
        self._socket.close()


def run(
    imei: str,
    tracker_id: str,
    address: tuple[str, int],
    home: list[float],
    *,
    scenario: str,
    speed: float,
    every: float,
    seed: int,
) -> None:
    from .__main__ import place, warn_about_overlap  # noqa: PLC0415

    fixes = SCENARIOS[scenario](every, random.Random(seed))  # noqa: S311
    length = max(fix.sent for fix in fixes)
    started = time.time() + length / speed - length
    warn_about_overlap(imei, started, started + length)
    try:
        collar = Collar(address, tracker_id)
    except OSError as error:
        raise SystemExit(
            f"No connection to {address[0]}:{address[1]}: {error}. "
            "Start it with: docker compose up -d --wait"
        ) from None
    begun = time.monotonic()

    def clock() -> float:
        return (time.monotonic() - begun) * speed

    last = fixes[0]
    try:
        collar.send(f"LK,0,0,{last.battery}")
        while fixes:
            wait = (fixes[0].sent - clock()) / speed
            if wait > 0:
                for command in collar.receive(wait):
                    print(f"{imei} komanda: {command}", flush=True)
                    if command == "CR":
                        now = clock()
                        collar.send(place_message(place(home, last), last, started + now))
                    elif match := re.fullmatch(r"UPLOAD,(\d+)", command):
                        every = float(match[1])
                        fixes = scenario_from(scenario, every, seed, after=clock())
                continue
            last = fixes.pop(0)
            collar.send(place_message(place(home, last), last, started + last.at))
            distance = round((last.east**2 + last.north**2) ** 0.5)
            print(f"{imei} {scenario}: {distance} m od kuće, na {every:g} s", flush=True)
        # What Traccar still has to say, for example that it does not know this collar.
        collar.receive(1)
    except ConnectionError as error:
        raise SystemExit(
            f"{tracker_id}: {error}. Is this number entered for the device in the panel?"
        ) from None
    finally:
        collar.close()
    print(f"{imei}: kraj", file=sys.stderr)
