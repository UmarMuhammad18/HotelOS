"""
Guest-related domain models.

Accessibility, contact and emergency fields are never logged, never stored and
never sent to a model provider. Log `GuestProfile.redacted()`, not the profile.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


def _utcnow() -> datetime:
    return datetime.now(UTC)


class MobilityAid(StrEnum):
    NONE = "none"
    WHEELCHAIR = "wheelchair"
    WALKER = "walker"
    CANE = "cane"
    SERVICE_ANIMAL = "service_animal"
    OTHER = "other"


class AccessibilityNeeds(BaseModel):
    """With `registered_disability` set, accessibility staff are added to every
    emergency and to high-priority work where getting around matters, such as a
    broken lift.
    """

    registered_disability: bool = False
    mobility_aid: MobilityAid = MobilityAid.NONE
    hearing_impairment: bool = False
    visual_impairment: bool = False
    requires_accessible_room: bool = False
    requires_evacuation_assistance: bool = False
    notes: str | None = Field(
        default=None,
        description="Free-text notes. Do NOT put medical diagnoses here; use a secure PMS record.",
    )


class EmergencyProfile(BaseModel):
    """Data the AI may use during emergencies. Kept minimal on purpose."""

    emergency_contact_name: str | None = None
    emergency_contact_phone: str | None = None
    preferred_language: str = "en"


class GuestProfile(BaseModel):
    """Canonical guest record from the AI's point of view.

    A projection: hotelos-api owns the record.
    """

    guest_id: str
    full_name: str
    vip: bool = False
    email: str | None = None
    phone: str | None = None
    language: str = "en"

    accessibility: AccessibilityNeeds = Field(default_factory=AccessibilityNeeds)
    emergency: EmergencyProfile = Field(default_factory=EmergencyProfile)

    # Learned preferences, populated by the memory layer.
    preferences: dict[str, Any] = Field(default_factory=dict)
    past_requests: list[str] = Field(default_factory=list)

    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)

    def redacted(self) -> dict[str, Any]:
        """The only view of a guest that may be logged."""
        return {"guest_id": self.guest_id, "vip": self.vip, "language": self.language}


class StayContext(BaseModel):
    """The current stay — everything agents need to act without a PMS hit."""

    guest: GuestProfile
    room_number: str
    check_in: date
    check_out: date
    reservation_id: str
    is_returning_guest: bool = False
    # IANA name, e.g. "Europe/London". Without it quiet hours are not applied,
    # because the local time is unknown.
    hotel_timezone: str | None = None
    # This property's quiet hours as "HH:MM". Without them the configured hours apply.
    quiet_hours_start: str | None = None
    quiet_hours_end: str | None = None
