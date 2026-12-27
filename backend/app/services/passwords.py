from anyio import to_thread
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

_hasher = PasswordHasher()  # Argon2id


def hash_password(password: str) -> str:
    return _hasher.hash(password)


# Checked when there is no real hash, so a missing account takes as long as a wrong password.
_DUMMY_HASH = hash_password("no such user")


def _verify(password: str, password_hash: str | None) -> bool:
    try:
        _hasher.verify(password_hash or _DUMMY_HASH, password)
    except (VerificationError, InvalidHashError):
        return False
    return password_hash is not None


async def verify_password(password: str, password_hash: str | None) -> bool:
    return await to_thread.run_sync(_verify, password, password_hash)


async def hash_password_async(password: str) -> str:
    return await to_thread.run_sync(hash_password, password)
