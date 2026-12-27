from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, EmailStr, Field, StringConstraints

from app.schemas.users import UserOut

Email = Annotated[EmailStr, StringConstraints(strip_whitespace=True, max_length=254)]
NewPassword = Annotated[str, Field(min_length=10, max_length=128)]


class ClientKind(StrEnum):
    MOBILE = "MOBILE"
    PANEL = "PANEL"


class LoginIn(BaseModel):
    email: Email
    password: Annotated[str, Field(min_length=1, max_length=128)]
    client: ClientKind


class TokensOut(BaseModel):
    access_token: str
    refresh_token: str


class LoginOut(BaseModel):
    user: UserOut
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


class HealthOut(BaseModel):
    status: str
    checks: dict[str, str]
