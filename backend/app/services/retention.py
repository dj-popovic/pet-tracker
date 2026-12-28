"""Deletes what may no longer be kept (chapter 11). The worker runs it once a day."""

import logging
from datetime import datetime, timedelta
from typing import cast

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import CursorResult, delete, exists, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.db import SessionLocal
from app.models import (
    Alarm,
    AlarmType,
    Invitation,
    LostReport,
    PanelSession,
    PasswordResetCode,
    Position,
    RefreshToken,
)
from app.services import traccar_db
from app.services.lost import REPORT_BEFORE
from app.services.settings import load_settings

logger = logging.getLogger(__name__)

BATCH = 5000
# The way to the first position outside, which comes before the alarm.
ALARM_BEFORE = timedelta(hours=1)
# Traccar only passes positions on. Its copy is needed for as long as the worker may look back for
# those that our server missed, which is 7 days.
TRACCAR_KEEPS = timedelta(days=14)
LOGINS_KEPT = timedelta(days=30)


class Retention(BaseModel):
    """Defaults. A row `retention.<name>` in `app_settings` replaces one."""

    model_config = ConfigDict(frozen=True, extra="ignore")

    position_days: int = Field(default=90, ge=7, le=730)
    # Of positions around an alarm or a lost report.
    linked_position_days: int = Field(default=730, ge=7, le=3650)


async def _delete_positions(db: AsyncSession, rules: Retention, now: datetime) -> int:
    old = now - timedelta(days=rules.position_days)
    very_old = now - timedelta(days=rules.linked_position_days)
    alarm = (
        exists()
        .where(
            Alarm.pet_id == Position.pet_id,
            # Says nothing about where the pet is.
            Alarm.type != AlarmType.LOW_BATTERY,
            Position.fix_time >= Alarm.opened_at - ALARM_BEFORE,
            Position.fix_time <= func.coalesce(Alarm.resolved_at, now),
        )
        .correlate(Position)
    )
    trigger = exists().where(Alarm.trigger_position_id == Position.id).correlate(Position)
    # Like `lost.period`. LEAST skips an empty value.
    seen = func.least(LostReport.reported_at, LostReport.last_seen_at)
    lost = (
        exists()
        .where(
            LostReport.pet_id == Position.pet_id,
            Position.fix_time >= seen - REPORT_BEFORE,
            Position.fix_time <= func.coalesce(LostReport.closed_at, now),
        )
        .correlate(Position)
    )
    await db.execute(
        update(Alarm)
        .where(
            Alarm.trigger_position_id.in_(select(Position.id).where(Position.fix_time < very_old))
        )
        .values(trigger_position_id=None)
        .execution_options(synchronize_session=False)
    )
    chosen = (
        select(Position.id)
        .where(
            Position.fix_time < old,
            or_(Position.fix_time < very_old, ~(alarm | trigger | lost)),
        )
        .limit(BATCH)
    )
    total = 0
    while True:
        result = await db.execute(
            delete(Position)
            .where(Position.id.in_(chosen))
            .execution_options(synchronize_session=False)
        )
        count = cast(CursorResult[tuple[()]], result).rowcount
        # In parts, so that positions can come in meanwhile.
        await db.commit()
        total += count
        if count < BATCH:
            return total


async def _delete_logins(db: AsyncSession, now: datetime) -> None:
    old = now - LOGINS_KEPT
    # A whole login at once: deleting one token deletes those it was exchanged for.
    alive = select(RefreshToken.family_id).where(RefreshToken.expires_at >= old)
    await db.execute(delete(RefreshToken).where(RefreshToken.family_id.not_in(alive)))
    for model in (PanelSession, PasswordResetCode):
        await db.execute(delete(model).where(model.expires_at < old))
    # An accepted one is the proof that the user accepted the terms.
    await db.execute(
        delete(Invitation).where(Invitation.expires_at < old, Invitation.accepted_at.is_(None))
    )
    await db.commit()


async def run() -> None:
    """Safe to repeat."""
    now = utcnow()
    async with SessionLocal() as db:
        rules = await load_settings(db, "retention.", Retention)
        positions = await _delete_positions(db, rules, now)
        await _delete_logins(db, now)
    keeps = min(TRACCAR_KEEPS, timedelta(days=rules.position_days))
    in_traccar = await traccar_db.delete_before(now - keeps)
    logger.info("old data deleted", extra={"positions": positions, "in_traccar": in_traccar})
