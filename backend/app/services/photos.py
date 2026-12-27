"""Pet photos on disk. They are never public: see `signed_url`."""

import asyncio
import io
import secrets
import uuid
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from app.clock import utcnow
from app.config import get_settings
from app.errors import ApiError
from app.models import PetPhoto
from app.schemas.pets import PhotoOut
from app.services.secrets import keyed_hash, same

MAX_BYTES = 10 * 1024 * 1024
MAX_PIXELS = 60_000_000
FULL_SIDE = 2048
THUMB_SIDE = 480
_HOUR = 3600

# Decoding is heavy on memory.
_decoding = asyncio.Semaphore(2)


def _encode(image: Image.Image, side: int) -> bytes:
    copy = image.copy()
    copy.thumbnail((side, side), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    # Only the pixels and the color profile are written: EXIF may hold the home's location.
    copy.save(out, "JPEG", quality=85, optimize=True, icc_profile=image.info.get("icc_profile"))
    return out.getvalue()


def _process(data: bytes) -> tuple[bytes, bytes]:
    refused = ApiError(422, "photo_invalid", "Send a JPEG, PNG or WebP image")
    try:
        with Image.open(io.BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as source:
            if source.width * source.height > MAX_PIXELS:
                raise ApiError(422, "photo_too_large", "The image has too many pixels")
            icc = source.info.get("icc_profile")
            source.draft("RGB", (FULL_SIDE, FULL_SIDE))
            upright = ImageOps.exif_transpose(source)
            if upright.mode in ("RGBA", "LA", "PA") or "transparency" in upright.info:
                rgba = upright.convert("RGBA")
                image = Image.new("RGB", rgba.size, "white")
                image.paste(rgba, mask=rgba.getchannel("A"))
            else:
                image = upright.convert("RGB")
            # A profile of another color model (CMYK, gray) would not match RGB pixels.
            image.info = {"icc_profile": icc} if icc and upright.mode == "RGB" else {}
            return _encode(image, FULL_SIDE), _encode(image, THUMB_SIDE)
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, SyntaxError):
        raise refused from None


def _paths(key: str) -> tuple[Path, Path]:
    folder = get_settings().media_dir
    return folder / f"{key}.jpg", folder / f"{key}-thumb.jpg"


async def store(data: bytes) -> str:
    """Check, clean and save an uploaded image. Returns its storage key."""
    async with _decoding:
        versions = await asyncio.to_thread(_process, data)
    key = secrets.token_hex(16)

    def _write() -> None:
        for path, content in zip(_paths(key), versions, strict=True):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)

    await asyncio.to_thread(_write)
    return key


async def remove(key: str) -> None:
    def _unlink() -> None:
        for path in _paths(key):
            path.unlink(missing_ok=True)

    await asyncio.to_thread(_unlink)


def file_path(key: str, *, thumb: bool) -> Path:
    return _paths(key)[1 if thumb else 0]


def _signature(photo_id: uuid.UUID, expires: int) -> str:
    return keyed_hash("photo", f"{photo_id}:{expires}")


def signed_url(photo_id: uuid.UUID, *, thumb: bool) -> str:
    """Works for one to two hours, and stays the same for an hour so that it can be cached."""
    expires = (int(utcnow().timestamp()) // _HOUR + 2) * _HOUR
    size = "thumb" if thumb else "full"
    return f"/api/photos/{photo_id}?size={size}&exp={expires}&sig={_signature(photo_id, expires)}"


def signature_ok(photo_id: uuid.UUID, expires: int, signature: str) -> bool:
    return expires > utcnow().timestamp() and same(signature, _signature(photo_id, expires))


def photo_out(photo: PetPhoto) -> PhotoOut:
    return PhotoOut(
        id=photo.id,
        kind=photo.kind,
        is_primary=photo.is_primary,
        url=signed_url(photo.id, thumb=False),
        thumb_url=signed_url(photo.id, thumb=True),
    )
