import io
import re
import uuid

import httpx
import pytest
from PIL import Image
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models import PetPhoto
from app.services import photos
from tests.conftest import People

GPS_IFD = 0x8825
ORIENTATION = 0x0112


def picture(
    fmt: str = "JPEG", size: tuple[int, int] = (3000, 1500), mode: str = "RGB", **options: object
) -> bytes:
    out = io.BytesIO()
    Image.new(mode, size, "red").save(out, fmt, **options)
    return out.getvalue()


async def upload(
    client: httpx.AsyncClient, people: People, data: bytes, **form: str
) -> httpx.Response:
    return await client.post(
        f"/api/pets/{people.rex.id}/photos",
        files={"file": ("pas.jpg", data, "image/jpeg")},
        data=form,
        headers=people.as_ana,
    )


def files_on_disk() -> list[str]:
    return sorted(path.name for path in get_settings().media_dir.iterdir())


@pytest.fixture(autouse=True)
def empty_media() -> None:
    for path in get_settings().media_dir.iterdir():
        path.unlink()


async def test_exif_is_removed_and_the_picture_is_upright(
    client: httpx.AsyncClient, people: People
) -> None:
    exif = Image.Exif()
    exif[ORIENTATION] = 6  # Taken with the phone on its side.
    exif.get_ifd(GPS_IFD)[2] = (45.0, 15.0, 0.0)
    original = picture(exif=exif)
    assert Image.open(io.BytesIO(original)).getexif().get_ifd(GPS_IFD)

    response = await upload(client, people, original, kind="FULL_BODY")
    assert response.status_code == 201, response.text
    body = response.json()
    assert (body["kind"], body["is_primary"]) == ("FULL_BODY", True)
    for url, longest in ((body["url"], 2048), (body["thumb_url"], 480)):
        served = await client.get(url)
        assert served.headers["content-type"] == "image/jpeg"
        assert "private" in served.headers["cache-control"]
        image = Image.open(io.BytesIO(served.content))
        assert not image.getexif()
        assert image.size == (longest // 2, longest)


@pytest.mark.parametrize(
    "data",
    [picture("PNG", (50, 50), "RGBA"), picture("PNG", (50, 50), "P"), picture("WEBP", (50, 50)),
     picture("JPEG", (50, 50), "CMYK")],
)  # fmt: skip
async def test_other_formats_become_jpeg(
    client: httpx.AsyncClient, people: People, data: bytes
) -> None:
    response = await upload(client, people, data)
    assert response.status_code == 201, response.text
    assert Image.open(io.BytesIO((await client.get(response.json()["url"])).content)).mode == "RGB"


@pytest.mark.parametrize(
    "data",
    [b"", b"not an image", b"<svg onload='alert(1)'/>", picture()[:500], picture("GIF", (9, 9))],
)
async def test_bad_files_are_refused(
    client: httpx.AsyncClient, people: People, data: bytes
) -> None:
    response = await upload(client, people, data)
    assert (response.status_code, response.json()["code"]) == (422, "photo_invalid")
    assert files_on_disk() == []


async def test_size_limits(
    client: httpx.AsyncClient, people: People, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(photos, "MAX_PIXELS", 100)
    assert (await upload(client, people, picture(size=(11, 10)))).json()["code"] == (
        "photo_too_large"
    )
    monkeypatch.setattr(photos, "MAX_BYTES", 100)
    assert (await upload(client, people, picture())).status_code == 413
    monkeypatch.undo()
    monkeypatch.setattr("app.api.pets.MAX_PHOTOS", 1)
    small = picture(size=(10, 10))
    assert (await upload(client, people, small)).status_code == 201
    assert (await upload(client, people, small)).json()["code"] == "too_many_photos"
    assert len(files_on_disk()) == 2


async def test_links_must_be_signed_and_expire(
    client: httpx.AsyncClient, people: People, monkeypatch: pytest.MonkeyPatch
) -> None:
    url = (await upload(client, people, picture(size=(10, 10)))).json()["url"]
    assert (await client.get(url)).status_code == 200
    photo_id = url.split("?")[0].rsplit("/", 1)[1]
    later = re.sub(r"exp=(\d+)", lambda m: f"exp={int(m[1]) + 3600}", url)
    other = url.replace(photo_id, str(uuid.uuid4()))
    for bad in (url.split("?")[0], later, other, url[:-1]):
        assert (await client.get(bad)).status_code == 404, bad
        # Being logged in does not replace the signature.
        assert (await client.get(bad, headers=people.as_nikola)).status_code == 404, bad
    from app.clock import utcnow

    expired = utcnow().timestamp() + 3 * 3600
    monkeypatch.setattr(photos, "utcnow", lambda: utcnow().fromtimestamp(expired, tz=None))
    assert (await client.get(url)).status_code == 404


async def test_primary_photo_and_delete(
    client: httpx.AsyncClient, people: People, db: AsyncSession
) -> None:
    small = picture(size=(10, 10))
    first, second = [(await upload(client, people, small)).json() for _ in range(2)]
    assert (first["is_primary"], second["is_primary"]) == (True, False)
    url = f"/api/pets/{people.rex.id}/photos"

    async def primary() -> list[str]:
        db.expire_all()
        rows = await db.scalars(select(PetPhoto.id).where(PetPhoto.is_primary))
        return [str(photo_id) for photo_id in rows]

    patched = await client.patch(
        f"{url}/{second['id']}", json={"is_primary": True, "kind": "FACE"}, headers=people.as_ana
    )
    assert patched.json()["kind"] == "FACE"
    assert await primary() == [second["id"]]
    listed = await client.get("/api/pets", headers=people.as_ana)
    assert listed.json()["items"][0]["photo"]["id"] == second["id"]

    await client.delete(f"{url}/{second['id']}", headers=people.as_ana)
    assert await primary() == [first["id"]]
    assert (await client.get(second["url"])).status_code == 404
    assert len(files_on_disk()) == 2
    await client.delete(f"{url}/{first['id']}", headers=people.as_ana)
    assert files_on_disk() == []
