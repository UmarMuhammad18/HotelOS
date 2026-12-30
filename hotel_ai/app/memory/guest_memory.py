"""What the advisor remembers about a guest between messages.

Used to spot a repeated problem and to give the model recent context.
hotelos-api owns the guest record. Only the name, VIP flag, language,
preferences and recent requests are kept here; contact, emergency and
accessibility details are dropped before storing.

A past request is stored as "<intent>|<ISO timestamp>|<first 120 characters>".
Callers may also send plain sentences in `past_requests`.
"""

from __future__ import annotations

import threading
from datetime import UTC, datetime, timedelta

from app.memory.store import MemoryStore
from app.models import AccessibilityNeeds, EmergencyProfile, GuestProfile
from app.safety.text import one_line

_MAX_PAST_REQUESTS = 50
_SEPARATOR = "|"


def encode_request(intent: str, summary: str, ts: datetime | None = None) -> str:
    when = (ts or datetime.now(UTC)).isoformat()
    return _SEPARATOR.join((intent, when, one_line(summary.replace(_SEPARATOR, " "), 120)))


def decode_request(line: str) -> tuple[str, datetime | None, str]:
    """Return (intent, time, summary). Plain sentences come back as the summary."""
    parts = line.split(_SEPARATOR, 2)
    if len(parts) != 3:
        return "", None, line
    intent, stamp, summary = parts
    try:
        when = datetime.fromisoformat(stamp)
    except ValueError:
        return intent, None, summary
    return intent, when if when.tzinfo else when.replace(tzinfo=UTC), summary


class GuestMemory:
    def __init__(self, store: MemoryStore) -> None:
        self._store = store
        # Every write reads the profile first, so two messages at once must not
        # overwrite each other.
        self._lock = threading.Lock()

    def get_profile(self, guest_id: str) -> GuestProfile | None:
        return self._store.get(guest_id)

    def upsert_from_reservation(self, profile: GuestProfile) -> GuestProfile:
        """Take the caller's facts as current and keep the requests seen here."""
        with self._lock:
            existing = self._store.get(profile.guest_id)
            history = existing.past_requests if existing else []
            known = {decode_request(line)[2] for line in history}
            earlier = [r for r in profile.past_requests if decode_request(r)[2] not in known]
            saved = profile.model_copy(
                update={
                    "email": None,
                    "phone": None,
                    "accessibility": AccessibilityNeeds(),
                    "emergency": EmergencyProfile(),
                    "preferences": {
                        **(existing.preferences if existing else {}),
                        **profile.preferences,
                    },
                    "past_requests": (earlier + history)[-_MAX_PAST_REQUESTS:],
                    "created_at": existing.created_at if existing else profile.created_at,
                    "updated_at": datetime.now(UTC),
                }
            )
            self._store.upsert(saved)
            return saved

    def record_request(self, guest_id: str, summary: str, intent: str | None = None) -> None:
        with self._lock:
            profile = self._store.get(guest_id)
            if profile is None:
                return
            line = encode_request(intent or "unclassified", summary)
            profile.past_requests = [*profile.past_requests, line][-_MAX_PAST_REQUESTS:]
            profile.updated_at = datetime.now(UTC)
            self._store.upsert(profile)

    def count_recent_intents(self, guest_id: str, intent: str, within: timedelta) -> int:
        profile = self._store.get(guest_id)
        if not intent or profile is None:
            return 0
        cutoff = datetime.now(UTC) - within
        count = 0
        for line in profile.past_requests:
            seen_intent, when, _ = decode_request(line)
            if seen_intent == intent and when is not None and when >= cutoff:
                count += 1
        return count

    def forget(self, guest_id: str) -> bool:
        with self._lock:
            return self._store.delete(guest_id)
