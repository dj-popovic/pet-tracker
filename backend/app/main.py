import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.routing import APIRoute

from app.api import (
    admin,
    alarms,
    auth,
    duty,
    equipment,
    health,
    invitations,
    lost,
    messages,
    owners,
    perimeter,
    personal_data,
    pets,
    tasks,
    tracking,
    users,
    vets,
)
from app.config import get_settings
from app.errors import ErrorResponse, install_error_handlers
from app.logs import configure_logging
from app.services import watchdog

settings = get_settings()
configure_logging(settings.log_level)

_docs = not settings.is_public


def _operation_id(route: APIRoute) -> str:
    # Becomes the function name in the generated TypeScript client.
    return route.name


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncIterator[None]:
    watching = asyncio.create_task(watchdog.watch())
    yield
    watching.cancel()
    with suppress(asyncio.CancelledError):
        await watching


app = FastAPI(
    title="pet-tracker",
    lifespan=_lifespan,
    docs_url="/api/docs" if _docs else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if _docs else None,
    generate_unique_id_function=_operation_id,
    responses={"4XX": {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
install_error_handlers(app)
app.include_router(health.router)
app.include_router(auth.router)
for module in (
    users,
    invitations,
    owners,
    pets,
    vets,
    tasks,
    equipment,
    tracking,
    perimeter,
    alarms,
    lost,
    duty,
    messages,
    admin,
    personal_data,
):
    app.include_router(module.router)
app.include_router(tracking.internal)
