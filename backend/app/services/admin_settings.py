"""The settings that an admin changes on the panel."""

import enum
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ValidationError
from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AppSetting
from app.schemas.common import invalid
from app.services.escalation import Times
from app.services.perimeter import Rules
from app.services.retention import Retention
from app.services.settings import AppRules, load_settings


@dataclass(frozen=True)
class _Group:
    model: type[BaseModel]
    # None of these may be smaller than the one before it.
    ordered: tuple[str, ...] = ()


_GROUPS = {
    "perimeter": _Group(Rules),
    "escalation": _Group(
        Times,
        (
            "push_again_minutes",
            "owner_call_minutes",
            "duty_call_minutes",
            "backup_call_minutes",
            "repeat_from_minutes",
        ),
    ),
    "retention": _Group(Retention, ("position_days", "linked_position_days")),
    "app": _Group(AppRules),
}
# The texts and forms of both apps rely on their values.
_FIXED = {"perimeter.max_pause_hours", "perimeter.known_minutes"}

_NAMES = [
    f"{group}.{name}"
    for group, config in _GROUPS.items()
    for name in config.model.model_fields
    if f"{group}.{name}" not in _FIXED
]
# In the API schema, so that the panel cannot forget to describe one.
SettingName = enum.StrEnum("SettingName", {name.replace(".", "_").upper(): name for name in _NAMES})

type Value = int | float | str


@dataclass(frozen=True)
class Setting:
    name: SettingName
    value: Value
    default: Value
    minimum: float | None
    maximum: float | None


def _limits(field: Mapping[str, Any]) -> tuple[float | None, float | None]:
    # "More than 0" has no smallest value to show.
    return field.get("minimum"), field.get("maximum")


async def current(db: AsyncSession) -> list[Setting]:
    settings = []
    for prefix, group in _GROUPS.items():
        values = await load_settings(db, f"{prefix}.", group.model)
        schema = group.model.model_json_schema()["properties"]
        for name, field in group.model.model_fields.items():
            if (full := f"{prefix}.{name}") in _FIXED:
                continue
            minimum, maximum = _limits(schema[name])
            value = getattr(values, name)
            settings.append(Setting(SettingName(full), value, field.default, minimum, maximum))
    return settings


def _error_code(kind: str) -> str:
    if kind.startswith(("greater_than", "less_than")):
        return "out_of_range"
    return "version_invalid" if kind == "string_pattern_mismatch" else kind


def _check(prefix: str, group: _Group, values: dict[str, Any]) -> tuple[BaseModel | None, dict]:
    try:
        result = group.model.model_validate(values)
    except ValidationError as exc:
        return None, {f"{prefix}.{e['loc'][0]}": _error_code(e["type"]) for e in exc.errors()}
    wrong = {
        f"{prefix}.{name}": "before_previous"
        for earlier, name in zip(group.ordered, group.ordered[1:], strict=False)
        if getattr(result, name) < getattr(result, earlier)
    }
    return result, wrong


async def change(
    db: AsyncSession, sent: Mapping[SettingName, Value | None], user_id: uuid.UUID
) -> list[dict[str, Any]]:
    """Saves all of it or nothing. Returns what is different now, for the audit log."""
    changes: list[dict[str, Any]] = []
    errors: dict[str, str] = {}
    for prefix, group in _GROUPS.items():
        old = await load_settings(db, f"{prefix}.", group.model)
        mine = {
            key.removeprefix(f"{prefix}."): value
            for key, value in sent.items()
            if key.startswith(f"{prefix}.")
        }
        new, wrong = _check(prefix, group, old.model_dump() | mine)
        errors |= wrong
        if new is None:
            continue
        for name in mine:
            before, after = getattr(old, name), getattr(new, name)
            if before == after:
                continue
            key = f"{prefix}.{name}"
            changes.append({"name": key, "from": before, "to": after})
            if after == group.model.model_fields[name].default:
                # A later version may bring a better default.
                await db.execute(delete(AppSetting).where(AppSetting.key == key))
                continue
            values = {"value": after, "updated_by_id": user_id}
            await db.execute(
                insert(AppSetting)
                .values(key=key, **values)
                .on_conflict_do_update(index_elements=[AppSetting.key], set_=values)
            )
    if errors:
        await db.rollback()
        raise invalid(errors)
    return changes
