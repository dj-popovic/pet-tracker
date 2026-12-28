"""Numbers that an admin may change, from `app_settings`."""

import logging
from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AppSetting

logger = logging.getLogger(__name__)


async def load_settings[T: BaseModel](db: AsyncSession, prefix: str, model: type[T]) -> T:
    """The defaults of `model`, with the rows `<prefix><name>` over them."""
    rows = await db.execute(
        select(AppSetting.key, AppSetting.value).where(AppSetting.key.startswith(prefix))
    )
    try:
        return model.model_validate({key.removeprefix(prefix): value for key, value in rows})
    except ValidationError as exc:
        # Guarding with the defaults is better than not guarding.
        logger.error("wrong settings", extra={"fields": [e["loc"] for e in exc.errors()]})
        return model()


class AppRules(BaseModel):
    """Defaults. A row `app.<name>` in `app_settings` replaces one."""

    model_config = ConfigDict(frozen=True, extra="ignore")

    # An older mobile app asks to be updated and shows nothing else.
    min_version: Annotated[str, StringConstraints(pattern=r"^\d{1,4}\.\d{1,4}\.\d{1,4}$")] = "0.0.0"
