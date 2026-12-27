"""Create .env from .env.example with random secrets. An existing .env is left alone."""

import secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
target = ROOT / ".env"

if target.exists():
    raise SystemExit(".env already exists, nothing changed.")

text = (ROOT / ".env.example").read_text(encoding="utf-8")
for name in ("POSTGRES_PASSWORD", "SECRET_KEY"):
    text = text.replace(f"{name}=\n", f"{name}={secrets.token_hex(32)}\n")
target.touch(mode=0o600)
target.write_text(text, encoding="utf-8")
print("Created .env")
