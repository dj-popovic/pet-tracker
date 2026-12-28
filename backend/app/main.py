from fastapi import FastAPI
from fastapi.routing import APIRoute

from app.api import (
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
    pets,
    tasks,
    tracking,
    users,
    vets,
)
from app.config import get_settings
from app.errors import ErrorResponse, install_error_handlers
from app.logs import configure_logging

settings = get_settings()
configure_logging(settings.log_level)

_docs = settings.environment != "production"


def _operation_id(route: APIRoute) -> str:
    # Becomes the function name in the generated TypeScript client.
    return route.name


app = FastAPI(
    title="pet-tracker",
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
):
    app.include_router(module.router)
app.include_router(tracking.internal)
