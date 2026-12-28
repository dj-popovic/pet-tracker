import re
from datetime import date
from typing import Annotated, Any, Optional

import phonenumbers
from fastapi import Depends, Query
from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    EmailStr,
    StringConstraints,
    ValidationError,
    create_model,
)
from pydantic_core import PydanticCustomError

from app.errors import ApiError

_ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


def _e164(value: str) -> str:
    """Accept what people type (064 123 4567, 00381..., +381...) and store E.164."""
    try:
        number = phonenumbers.parse(value, "RS")
    except phonenumbers.NumberParseException:
        number = None
    if number is None or not phonenumbers.is_valid_number(number):
        raise PydanticCustomError("phone_invalid", "Not a valid phone number")
    return phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164)


def _blank_to_none(value: Any) -> Any:
    return None if isinstance(value, str) and not value.strip() else value


BlankToNone = BeforeValidator(_blank_to_none)


def _text(max_length: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, min_length=1, max_length=max_length)


def _iso_date(value: Any) -> Any:
    # Pydantic alone would also read 0 as 1970-01-01.
    if isinstance(value, date) or (isinstance(value, str) and _ISO_DATE.fullmatch(value)):
        return value
    raise PydanticCustomError("date_invalid", "Expected YYYY-MM-DD")


Date = Annotated[date, BeforeValidator(_iso_date)]
Phone = Annotated[str, StringConstraints(max_length=40), AfterValidator(_e164)]
Email = Annotated[EmailStr, StringConstraints(strip_whitespace=True, max_length=254)]
ShortText = Annotated[str, _text(100)]
Line = Annotated[str, _text(200)]

# A cleared form field arrives as "" and is stored as NULL.
OptionalPhone = Annotated[Phone | None, BlankToNone]
OptionalEmail = Annotated[Email | None, BlankToNone]
OptionalShortText = Annotated[ShortText | None, BlankToNone]
OptionalLine = Annotated[Line | None, BlankToNone]
Note = Annotated[str, _text(2000)]
OptionalNote = Annotated[Note | None, BlankToNone]


class In(BaseModel):
    """Request bodies. Unknown fields are refused, so a typo is not silently ignored."""

    model_config = ConfigDict(extra="forbid")


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page[T](BaseModel):
    items: list[T]
    total: int


class Paging:
    def __init__(
        self,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> None:
        self.limit = limit
        self.offset = offset


PagingDep = Annotated[Paging, Depends()]
Search = Annotated[str | None, Query(max_length=100)]


def patch_of(model: type[BaseModel], name: str) -> type[BaseModel]:
    """The same fields, all optional. `merge` checks the result against `model`."""
    fields: dict[str, Any] = {
        key: (Optional[field.rebuild_annotation()], None)  # noqa: UP045
        for key, field in model.model_fields.items()
    }
    return create_model(name, __base__=In, **fields)


def merge[M: BaseModel](model: type[M], current: object, patch: BaseModel) -> M:
    """The stored values with the sent ones on top, checked as a whole."""
    values = {key: getattr(current, key, None) for key in model.model_fields}
    try:
        return model.model_validate(values | patch.model_dump(exclude_unset=True))
    except ValidationError as exc:
        raise invalid(
            {".".join(map(str, error["loc"])): error["type"] for error in exc.errors()}
        ) from None


def invalid(fields: dict[str, str]) -> ApiError:
    return ApiError(422, "validation_error", "Invalid input", fields=fields)
