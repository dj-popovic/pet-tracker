"""Traccar's REST API, https://www.traccar.org/api-reference/. Reachable only inside our network."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Annotated, Any

import httpx
from fastapi import Depends
from pydantic import BaseModel, ConfigDict, TypeAdapter
from pydantic.alias_generators import to_camel

from app.config import get_settings


class _Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class TraccarDevice(_Model):
    id: int
    unique_id: str
    status: str | None = None
    # Of any message, also one without a position.
    last_update: datetime | None = None


class TraccarPosition(_Model):
    device_id: int
    protocol: str | None = None
    server_time: datetime
    device_time: datetime
    fix_time: datetime
    valid: bool
    latitude: float
    longitude: float
    # Knots.
    speed: float | None = None
    accuracy: float | None = None
    # What the device saw around it: `wifiAccessPoints`, `cellTowers`.
    network: dict[str, Any] | None = None
    attributes: dict[str, Any] = {}


class ForwardedPosition(BaseModel):
    """What Traccar 6.9.1 sends. Not documented; recorded in tests/fixtures."""

    position: TraccarPosition
    device: TraccarDevice


_devices = TypeAdapter(list[TraccarDevice])
_positions = TypeAdapter(list[TraccarPosition])

# Any problem on the way to Traccar or in its answer.
TraccarError = httpx.HTTPError


class Traccar:
    def __init__(self, client: httpx.AsyncClient) -> None:
        self._client = client

    async def _call(self, method: str, path: str, **options: Any) -> httpx.Response:
        response = await self._client.request(method, path, **options)
        response.raise_for_status()
        return response

    async def devices(self) -> list[TraccarDevice]:
        return _devices.validate_json(
            (await self._call("GET", "/api/devices", params={"all": "true"})).content
        )

    async def register(self, imei: str, name: str) -> int:
        body = {"uniqueId": imei, "name": name}
        return int((await self._call("POST", "/api/devices", json=body)).json()["id"])

    async def rename(self, device_id: int, unique_id: str) -> None:
        body = {"id": device_id, "uniqueId": unique_id, "name": unique_id}
        await self._call("PUT", f"/api/devices/{device_id}", json=body)

    async def delete(self, device_id: int) -> None:
        await self._call("DELETE", f"/api/devices/{device_id}")

    async def positions(
        self, device_id: int, since: datetime, until: datetime
    ) -> list[TraccarPosition]:
        """All positions with a fix time in the period, oldest first."""
        period = {"from": since.isoformat(), "to": until.isoformat()}
        response = await self._call(
            "GET", "/api/positions", params={"deviceId": device_id, **period}
        )
        return _positions.validate_json(response.content)

    async def locate(self, device_id: int) -> None:
        body = {"deviceId": device_id, "type": "positionSingle"}
        await self._call("POST", "/api/commands/send", json=body)

    async def set_interval(self, device_id: int, seconds: int) -> None:
        body = {
            "deviceId": device_id,
            "type": "positionPeriodic",
            "attributes": {"frequency": seconds},
        }
        await self._call("POST", "/api/commands/send", json=body)

    async def ping(self) -> None:
        await self._call("GET", "/api/server", timeout=2)


@asynccontextmanager
async def open_traccar() -> AsyncIterator[Traccar]:
    settings = get_settings()
    async with httpx.AsyncClient(
        base_url=settings.traccar_url,
        headers={"Authorization": f"Bearer {settings.traccar_api_token}"},
        timeout=10,
        # Never through a proxy: it is on our own network.
        trust_env=False,
    ) as client:
        yield Traccar(client)


async def get_traccar() -> AsyncIterator[Traccar]:
    async with open_traccar() as traccar:
        yield traccar


TraccarDep = Annotated[Traccar, Depends(get_traccar)]
