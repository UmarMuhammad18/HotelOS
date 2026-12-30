"""
HotelEvent — the single entry point for the AI layer.

hotelos-api submits one to /v1/events and the orchestrator decides what to do.
"""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Annotated, Any
from uuid import uuid4

from pydantic import BaseModel, BeforeValidator, Field

MAX_EVENT_TEXT = 4000


def _trim(value: Any) -> Any:
    """Shorten rather than reject: losing a guest's message is worse."""
    return value[:MAX_EVENT_TEXT] if isinstance(value, str) else value


EventText = Annotated[str, BeforeValidator(_trim)]


def _utcnow() -> datetime:
    return datetime.now(UTC)


class EventChannel(StrEnum):
    GUEST_CHAT = "guest_chat"
    GUEST_APP = "guest_app"
    VOICE = "voice"
    STAFF_CHAT = "staff_chat"
    SENSOR = "sensor"
    SYSTEM = "system"


class HotelEvent(BaseModel):
    """A raw signal that the AI must reason about."""

    id: str = Field(default_factory=lambda: f"evt_{uuid4().hex[:12]}")
    channel: EventChannel
    reservation_id: str
    room_number: str
    guest_id: str

    text: EventText = Field(..., description="What the guest or system said. Untrusted.")
    metadata: dict[str, Any] = Field(default_factory=dict)

    received_at: datetime = Field(default_factory=_utcnow)
    trace_id: str | None = None
