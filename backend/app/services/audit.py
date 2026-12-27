import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog


def record(
    db: AsyncSession,
    action: str,
    *,
    actor_id: uuid.UUID | None,
    ip: str | None,
    details: dict[str, Any] | None = None,
) -> None:
    """Added to the caller's transaction. Never put passwords, codes or tokens in `details`."""
    db.add(AuditLog(action=action, actor_id=actor_id, ip=ip, details=details))
