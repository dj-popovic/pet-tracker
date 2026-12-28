"""Run from the folder `tools`:

python3 -m simulator --imei 000000000000001 --scenario escape --speed 10

`--protocol watch --tracker-id 1234567890` plays a real collar, which also receives commands.
See docs/OGRLICA.md.

With `--speed` the walk starts in the past and ends now, because the server refuses positions
from the future.
"""

import argparse
import json
import math
import random
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from . import watch
from .scenarios import SCENARIOS, Fix

HOMES: dict[str, list[float]] = json.loads(
    (Path(__file__).parent / "homes.json").read_text(encoding="utf-8")
)
_METERS_PER_DEGREE = 111_320
_KNOTS_PER_MS = 1.943844


def place(home: list[float], fix: Fix) -> tuple[float, float]:
    lat = home[0] + fix.north / _METERS_PER_DEGREE
    return lat, home[1] + fix.east / (_METERS_PER_DEGREE * math.cos(math.radians(home[0])))


def message(imei: str, home: list[float], fix: Fix, started: float) -> dict[str, str]:
    """https://www.traccar.org/osmand/"""
    lat, lon = place(home, fix)
    values = {
        "id": imei,
        "timestamp": str(round(started + fix.at)),
        "lat": f"{lat:.6f}",
        "lon": f"{lon:.6f}",
        "speed": f"{fix.speed_ms * _KNOTS_PER_MS:.2f}",
        "accuracy": str(fix.accuracy),
        "batt": str(fix.battery),
    }
    # Traccar keeps a value it does not know under the same name, and this is its own name.
    return values | ({"alarm": "removing"} if fix.removed else {})


def send(url: str, values: dict[str, str]) -> None:
    # Traccar may be starting up. A real collar would also try again.
    for attempt in range(5):
        try:
            address = f"{url}/?{urllib.parse.urlencode(values)}"
            with urllib.request.urlopen(address, timeout=10):  # noqa: S310
                return
        except urllib.error.HTTPError as error:
            raise SystemExit(
                f"Traccar refused {values['id']} ({error.code}). Is the device entered in the "
                "panel? A new one is known after a minute at most."
            ) from None
        except OSError as error:
            if attempt == 4:
                raise SystemExit(
                    f"No connection to {url}: {error}. Start it with: docker compose up -d --wait"
                ) from None
            time.sleep(1 + attempt)


def warn_about_overlap(imei: str, start: float, end: float) -> None:
    """Two walks at the same time look like a dog that jumps from one place to another."""
    ends = Path(tempfile.gettempdir()) / f"pet-tracker-simulator-{imei}"
    previous = float(ends.read_text(encoding="utf-8")) if ends.exists() else 0.0
    if start < previous:
        minutes = math.ceil((previous - start) / 60)
        print(
            f"Upozorenje za {imei}: ova šetnja počinje {minutes} min pre kraja prethodne, pa će "
            "se dva traga preklopiti u istoriji. Sačekaj ili pokreni sa --speed 1.",
            file=sys.stderr,
        )
    ends.write_text(str(end), encoding="utf-8")


def run(imei: str, scenario: str, speed: float, every: float, url: str, seed: int) -> None:
    home = HOMES[imei]
    fixes = SCENARIOS[scenario](every, random.Random(seed))  # noqa: S311
    length = max(fix.sent for fix in fixes)
    begun = time.monotonic()
    # Ends "now" after `length / speed` real seconds.
    started = time.time() + length / speed - length
    warn_about_overlap(imei, started, started + length)
    for number, fix in enumerate(fixes, start=1):
        time.sleep(max(0, begun + fix.sent / speed - time.monotonic()))
        send(url, message(imei, home, fix, started))
        distance = round(math.hypot(fix.east, fix.north))
        print(f"{imei} {scenario} {number}/{len(fixes)}: {distance} m od kuće", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(prog="simulator", description=__doc__.splitlines()[0])
    parser.add_argument("--imei", required=True, help="broj uređaja ili `all` za sve probne")
    parser.add_argument("--scenario", default="inside", choices=SCENARIOS)
    parser.add_argument("--speed", type=float, default=1, help="koliko puta brže od stvarnosti")
    parser.add_argument("--interval", type=float, default=10, help="sekundi između dva slanja")
    parser.add_argument("--home", help="mesto za uređaj koji nije probni, npr. 45.2571,19.8479")
    parser.add_argument("--url", default="http://127.0.0.1:5055")
    parser.add_argument("--protocol", default="osmand", choices=("osmand", "watch"))
    parser.add_argument("--tracker-id", help="broj koji ogrlica šalje (samo za --protocol watch)")
    parser.add_argument("--collar-port", type=int, default=5093, help="za --protocol watch")
    parser.add_argument("--seed", type=int, default=1, help="isti broj daje isto kretanje")
    args = parser.parse_args()
    if args.speed <= 0 or args.interval <= 0:
        parser.error("--speed i --interval moraju biti veći od nule")
    if args.home:
        HOMES[args.imei] = [float(part) for part in args.home.split(",")]
    if args.imei != "all" and args.imei not in HOMES:
        parser.error("nepoznat uređaj, dodaj --home ŠIRINA,DUŽINA")

    if args.protocol == "watch":
        if not args.tracker_id or args.imei == "all":
            parser.error("--protocol watch traži jedan --imei i --tracker-id")
        host = urllib.parse.urlsplit(args.url).hostname or "127.0.0.1"
        watch.run(
            args.imei,
            args.tracker_id,
            (host, args.collar_port),
            HOMES[args.imei],
            scenario=args.scenario,
            speed=args.speed,
            every=args.interval,
            seed=args.seed,
        )
        return

    imeis = sorted(HOMES) if args.imei == "all" else [args.imei]
    failed: list[str] = []

    def one(index: int, imei: str) -> None:
        try:
            run(imei, args.scenario, args.speed, args.interval, args.url, args.seed + index)
        except SystemExit as error:
            failed.append(str(error))

    threads = [threading.Thread(target=one, args=item, daemon=True) for item in enumerate(imeis)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    if failed:
        sys.exit("\n".join(failed))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(130)
