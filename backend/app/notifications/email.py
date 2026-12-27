import logging
from dataclasses import dataclass
from typing import Protocol

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class EmailMessage:
    to: str
    subject: str
    body: str


class EmailProvider(Protocol):
    async def send(self, message: EmailMessage) -> None: ...


class LogEmailProvider:
    """Development only: the message, reset code included, goes to the log.

    `Settings` refuses to start production with it.
    """

    async def send(self, message: EmailMessage) -> None:
        logger.info("email", extra={"to": message.to, "email_body": message.body})


def get_email_provider() -> EmailProvider:
    return LogEmailProvider()
