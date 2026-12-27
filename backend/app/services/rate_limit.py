"""Attempt counters in the database, so they survive restarts and cover all processes."""

import math
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import case, delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.errors import ApiError
from app.models import RateLimit
from app.services.secrets import keyed_hash


@dataclass(frozen=True)
class Limit:
    name: str
    subject: str
    max_attempts: int
    window: timedelta

    @property
    def key(self) -> str:
        # Hashed: emails and addresses do not belong in this table.
        return f"{self.name}:{keyed_hash('rate-limit', self.subject)}"


async def hit(db: AsyncSession, *limits: Limit) -> None:
    """Count one attempt against each limit, commit, and raise 429 if any is exceeded."""
    now = utcnow()
    retry_after = 0
    # Always in the same order, so that parallel requests cannot deadlock.
    for limit in sorted(limits, key=lambda item: item.key):
        expired = RateLimit.resets_at <= now
        fresh_reset = now + limit.window
        query = (
            insert(RateLimit)
            .values(key=limit.key, count=1, resets_at=fresh_reset)
            .on_conflict_do_update(
                index_elements=[RateLimit.key],
                set_={
                    "count": case((expired, 1), else_=RateLimit.count + 1),
                    "resets_at": case((expired, fresh_reset), else_=RateLimit.resets_at),
                    "updated_at": now,
                },
            )
            .returning(RateLimit.count, RateLimit.resets_at)
        )
        count, resets_at = (await db.execute(query)).one()
        if count > limit.max_attempts:
            retry_after = max(retry_after, math.ceil((resets_at - now).total_seconds()))
    await db.commit()
    if retry_after:
        raise ApiError(
            429,
            "too_many_attempts",
            "Too many attempts, try again later",
            headers={"Retry-After": str(retry_after)},
        )


async def reset(db: AsyncSession, limit: Limit) -> None:
    await db.execute(delete(RateLimit).where(RateLimit.key == limit.key))


async def delete_expired(db: AsyncSession) -> None:
    await db.execute(delete(RateLimit).where(RateLimit.resets_at <= utcnow()))
