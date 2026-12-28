from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, Field

from app.schemas.common import Email
from app.schemas.users import MeOut

NewPassword = Annotated[str, Field(min_length=10, max_length=128)]


class ClientKind(StrEnum):
    MOBILE = "MOBILE"
    PANEL = "PANEL"


class LoginIn(BaseModel):
    email: Email
    password: Annotated[str, Field(min_length=1, max_length=128)]
    client: ClientKind
    # From the authenticator app. Asked for with the error `totp_required`.
    totp_code: Annotated[str | None, Field(max_length=10)] = None


class TokensOut(BaseModel):
    access_token: str
    refresh_token: str


class LoginOut(BaseModel):
    user: MeOut
    # Only for the mobile app. The panel gets cookies.
    tokens: TokensOut | None


class RefreshIn(BaseModel):
    refresh_token: Annotated[str, Field(max_length=128)]


class LogoutIn(BaseModel):
    refresh_token: Annotated[str | None, Field(max_length=128)] = None


class ForgotPasswordIn(BaseModel):
    email: Email


class ResetPasswordIn(BaseModel):
    email: Email
    code: Annotated[str, Field(min_length=8, max_length=20)]
    new_password: NewPassword


class PasswordIn(BaseModel):
    password: Annotated[str, Field(min_length=1, max_length=128)]


class TotpSetupOut(BaseModel):
    # For typing it in by hand.
    secret: str
    # An image as a data: address.
    qr_code: str


class TotpCodeIn(BaseModel):
    code: Annotated[str, Field(min_length=6, max_length=10)]


class HealthOut(BaseModel):
    status: str
    checks: dict[str, str]
