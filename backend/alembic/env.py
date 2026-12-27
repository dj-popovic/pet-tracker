import os

from sqlalchemy import create_engine

from alembic import context
from app.models import Base

# Read directly: migrations do not need the application's other settings.
DATABASE_URL = os.environ["DATABASE_URL"]


def include_name(name: str | None, type_: str, parent_names: dict[str, str | None]) -> bool:
    # Created by PostGIS, not by us.
    return not (type_ == "table" and name == "spatial_ref_sys")


def run() -> None:
    engine = create_engine(DATABASE_URL)
    with engine.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=Base.metadata,
            include_name=include_name,
            compare_server_default=True,
        )
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if context.is_offline_mode():
    raise SystemExit("Offline migrations are not supported.")
run()
