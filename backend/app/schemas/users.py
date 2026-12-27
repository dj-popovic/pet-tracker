import uuid

from pydantic import BaseModel, ConfigDict

from app.models import Role


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    first_name: str
    last_name: str
    phone: str | None
    role: Role
    is_active: bool


class UserPage(BaseModel):
    items: list[UserOut]
    total: int
