from datetime import timedelta
from functools import lru_cache
from pathlib import Path
from typing import Literal, Self

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # "staging" is a trial server on the internet: as strict as production, but the messages may
    # be simulated.
    environment: Literal["development", "test", "staging", "production"] = "development"
    # Two-step login for the staff. Always on for a server on the internet.
    require_totp: bool = False
    database_url: str
    secret_key: str = Field(min_length=32)
    # Only the logging adapter exists so far; a real one is chosen before going live.
    email_provider: Literal["log"] = "log"
    # Push, SMS and calls are only shown on the screen: see services/messages.py.
    messages_provider: Literal["simulated"] = "simulated"
    log_level: str = "INFO"
    traccar_url: str = "http://traccar:8082"
    traccar_api_token: str = Field(min_length=16)
    # Proves that a position comes from our Traccar.
    traccar_forward_token: str = Field(min_length=16)
    media_dir: Path = Path("/data/media")

    access_token_ttl: timedelta = timedelta(minutes=15)
    refresh_token_ttl: timedelta = timedelta(days=60)
    panel_session_ttl: timedelta = timedelta(days=7)
    panel_session_idle_ttl: timedelta = timedelta(hours=12)
    password_reset_ttl: timedelta = timedelta(minutes=30)
    invitation_ttl: timedelta = timedelta(days=7)

    @property
    def is_public(self) -> bool:
        return self.environment in ("staging", "production")

    @property
    def totp_required(self) -> bool:
        return self.require_totp or self.is_public

    @model_validator(mode="after")
    def _safe_in_production(self) -> Self:
        if self.environment == "production" and self.email_provider == "log":
            raise ValueError("a real email provider is required: reset codes would go to the log")
        if self.environment == "production" and self.messages_provider == "simulated":
            raise ValueError("a real provider is required: nobody would hear about an alarm")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
