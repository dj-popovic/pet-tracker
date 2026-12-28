"""Messages to people: push, SMS and calls.

NOTHING LEAVES THE SYSTEM. Every message is only a row in `notifications`. The app and the panel
show it marked as simulated, and there somebody can also "answer" a call. The real push, SMS and
calls come here once a provider is chosen (docs/OTVORENA-PITANJA.md).
"""

import unicodedata
import uuid
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import utcnow
from app.models import (
    Alarm,
    AlarmEvent,
    AlarmEventType,
    Channel,
    MessageStatus,
    Notification,
    User,
)

SMS_LENGTH = 160
_EVENT = {
    Channel.PUSH: AlarmEventType.PUSH_SENT,
    Channel.SMS: AlarmEventType.SMS_SENT,
    Channel.CALL: AlarmEventType.CALL_STARTED,
}


@dataclass(frozen=True)
class Person:
    """Somebody with an account, or the backup contact, who has none."""

    name: str
    phone: str | None
    user_id: uuid.UUID | None = None
    push: bool = False


def person(user: User) -> Person:
    return Person(f"{user.first_name} {user.last_name}", user.phone, user.id, user.push_enabled)


def plain(text: str) -> str:
    """Without diacritics, because with them an SMS holds only 70 characters."""
    text = text.replace("đ", "dj").replace("Đ", "Dj").replace("„", '"').replace("“", '"')
    letters = unicodedata.normalize("NFKD", text)
    return "".join(c for c in letters if ord(c) < 128)


def sms_text(text: str, alarm_id: uuid.UUID) -> str:
    """A link and never the coordinates (chapter 9)."""
    link = f" pettracker://alarm/{alarm_id}"
    return plain(text)[: SMS_LENGTH - len(link)].rstrip() + link


def send(
    db: AsyncSession,
    channel: Channel,
    people: Sequence[Person],
    title: str,
    body: str,
    *,
    alarm: Alarm | None = None,
    loud: bool = False,
) -> None:
    now = utcnow()
    if channel is Channel.PUSH:
        reached = [who for who in people if who.user_id and who.push]
    else:
        reached = [who for who in people if who.phone]
    if channel is Channel.SMS:
        if alarm is None:
            raise ValueError("an SMS needs an alarm to link to")
        body = sms_text(body, alarm.id)
    for who in reached:
        db.add(
            Notification(
                channel=channel,
                status=MessageStatus.RINGING if channel is Channel.CALL else MessageStatus.SENT,
                user_id=who.user_id,
                recipient=who.name,
                phone=who.phone if channel is not Channel.PUSH else None,
                alarm_id=alarm.id if alarm else None,
                title=title,
                body=body,
                is_loud=loud,
                sent_at=now,
            )
        )
    if alarm and reached:
        names = ", ".join(who.name for who in reached)
        db.add(AlarmEvent(alarm_id=alarm.id, type=_EVENT[channel], at=now, note=names))
