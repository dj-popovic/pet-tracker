"""Six digits from an authenticator app (RFC 6238), the second step of a staff login."""

import base64
import hashlib
import hmac
import secrets
from datetime import datetime
from urllib.parse import quote

import segno
from cryptography.fernet import Fernet

from app.config import get_settings

ISSUER = "Pet Tracker"
_STEP_S = 30
_DIGITS = 6


def _box() -> Fernet:
    """The secrets are encrypted, so that a copy of the database is not enough to log in."""
    key = hashlib.sha256(f"totp:{get_settings().secret_key}".encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode()


def encrypt(secret: str) -> str:
    return _box().encrypt(secret.encode()).decode()


def decrypt(stored: str) -> str:
    return _box().decrypt(stored.encode()).decode()


def step_at(moment: datetime) -> int:
    return int(moment.timestamp()) // _STEP_S


def code(secret: str, step: int) -> str:
    digest = hmac.new(base64.b32decode(secret), step.to_bytes(8), hashlib.sha1).digest()
    start = digest[-1] & 0x0F
    number = int.from_bytes(digest[start : start + 4]) & 0x7FFFFFFF
    return f"{number % 10**_DIGITS:0{_DIGITS}}"


def matching_step(secret: str, typed: str, now: datetime) -> int | None:
    """The step the code belongs to. A phone's clock may be off by up to one step."""
    digits = "".join(typed.split())
    current = step_at(now)
    for step in (current, current - 1, current + 1):
        if hmac.compare_digest(code(secret, step).encode(), digits.encode()):
            return step
    return None


def qr_code(secret: str, email: str) -> str:
    """An image address (data:) for the authenticator app to scan."""
    label = quote(f"{ISSUER}:{email}")
    uri = f"otpauth://totp/{label}?secret={secret}&issuer={quote(ISSUER)}"
    return segno.make(uri, error="m").svg_data_uri(scale=5, border=4, light="white")
