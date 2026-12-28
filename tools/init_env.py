"""Create .env from .env.example with random secrets.

An existing .env keeps all its values. Only what a newer version added is put at the end.
"""

import re
import secrets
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


def main() -> None:
    target = ROOT / ".env"
    example = (ROOT / ".env.example").read_text(encoding="utf-8")
    if not target.exists():
        target.touch(mode=0o600)
        target.write_text(with_secrets(example), encoding="utf-8")
        print("Created .env")
        return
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
