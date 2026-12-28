"""Column types shared by the models."""

import enum
import re
from typing import Annotated, Any

from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from sqlalchemy import Enum, func
from sqlalchemy.dialects.postgresql.base import ischema_names
from sqlalchemy.types import UserDefinedType


def str_enum(cls: type[enum.StrEnum], name: str) -> Enum:
    return Enum(cls, native_enum=False, create_constraint=True, length=16, name=name)


# Six decimals are about 10 cm. Rounded here, so that a stored point equals the sent one.
_Degrees = AfterValidator(lambda value: round(value, 6))


class Point(BaseModel):
    """A place on the map."""

    model_config = ConfigDict(frozen=True)

    lat: Annotated[float, Field(ge=-90, le=90), _Degrees]
    lon: Annotated[float, Field(ge=-180, le=180), _Degrees]


_WKT = re.compile(r"POINT\((\S+) (\S+)\)")


class GeographyPoint(UserDefinedType[Point]):
    """`geography(POINT, 4326)`: PostGIS measures it in meters. In Python it is a `Point`."""

    cache_ok = True

    def __init__(self, *_: object) -> None:
        """The arguments come from reading the database, during the check of migrations."""

    def get_col_spec(self, **_: Any) -> str:
        return "geography(POINT,4326)"

    def bind_processor(self, dialect: Any) -> Any:
        def process(value: Point | None) -> str | None:
            # WKT has the longitude first.
            return f"SRID=4326;POINT({value.lon} {value.lat})" if value else None

        return process

    def bind_expression(self, bindvalue: Any) -> Any:
        return func.ST_GeogFromText(bindvalue, type_=self)

    def column_expression(self, colexpr: Any) -> Any:
        return func.ST_AsText(colexpr, type_=self)

    def result_processor(self, dialect: Any, coltype: Any) -> Any:
        def process(value: str | None) -> Point | None:
            if value is None:
                return None
            match = _WKT.fullmatch(value)
            if match is None:
                raise ValueError("not a point")
            return Point(lat=float(match[2]), lon=float(match[1]))

        return process


ischema_names["geography"] = GeographyPoint
