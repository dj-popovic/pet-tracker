"""Create .env from .env.example with random secrets.

An existing .env keeps all its values. Only what a newer version added is put at the end.

    python3 tools/init_env.py                      a computer for development
    python3 tools/init_env.py --domain example.rs  a server, for docs/SERVER.md
"""

import argparse
import re
import secrets
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SECRETS = (
    "POSTGRES_PASSWORD",
    "SECRET_KEY",
    "TRACCAR_DB_PASSWORD",
    "TRACCAR_API_TOKEN",
    "TRACCAR_FORWARD_TOKEN",
)


def names(text: str) -> set[str]:
    return set(re.findall(r"^([A-Z_]+)=", text, flags=re.MULTILINE))


def with_secrets(text: str) -> str:
    for name in SECRETS:
        text = text.replace(f"{name}=\n", f"{name}={secrets.token_hex(32)}\n")
    return text


def for_server(text: str, domain: str) -> str:
    text = text.replace("ENVIRONMENT=development\n", "ENVIRONMENT=staging\n")
    text = text.replace("# DOMAIN=\n", f"DOMAIN={domain}\n")
    return re.sub(r"^# (COMPOSE_\w+=)", r"\1", text, flags=re.MULTILINE)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--domain", help="the address of the server, without https://")
    domain = parser.parse_args().domain
    if domain is not None and not re.fullmatch(r"[a-z0-9.-]+", domain):
        sys.exit("The domain may have only small letters, digits, dots and dashes.")
    target = ROOT / ".env"
    example = (ROOT / ".env.example").read_text(encoding="utf-8")
    if not target.exists():
        target.touch(mode=0o600)
        text = for_server(example, domain) if domain else example
        target.write_text(with_secrets(text), encoding="utf-8")
        print("Created .env")
        return
    if domain:
        sys.exit("There is already a .env. Change it by hand, as docs/SERVER.md says.")
    current = target.read_text(encoding="utf-8")
    missing = [
        line + "\n"
        for line in example.splitlines()
        if (match := re.match(r"([A-Z_]+)=", line)) and match[1] not in names(current)
    ]
    if not missing:
        print(".env is complete, nothing changed.")
        return
    separator = "" if current.endswith("\n") else "\n"
    target.write_text(current + separator + with_secrets("".join(missing)), encoding="utf-8")
    print("Added to .env:", ", ".join(line.split("=")[0] for line in missing))


if __name__ == "__main__":
    main()
