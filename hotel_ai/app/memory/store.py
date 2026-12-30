"""Where guest memory lives.

InMemoryStore is the default: bounded, and gone when the process stops.
JSONFileStore keeps it on disk and suits one worker only.
"""

from __future__ import annotations

import json
import os
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Any, Protocol

from app.models import GuestProfile
from app.utils.logging import get_logger

log = get_logger(__name__)


class MemoryStore(Protocol):
    def get(self, guest_id: str) -> GuestProfile | None: ...
    def upsert(self, profile: GuestProfile) -> None: ...
    def delete(self, guest_id: str) -> bool: ...


class InMemoryStore:
    def __init__(self, max_guests: int = 5000) -> None:
        self._max = max_guests
        self._data: OrderedDict[str, GuestProfile] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, guest_id: str) -> GuestProfile | None:
        with self._lock:
            profile = self._data.get(guest_id)
            return profile.model_copy(deep=True) if profile else None

    def upsert(self, profile: GuestProfile) -> None:
        with self._lock:
            self._data[profile.guest_id] = profile.model_copy(deep=True)
            self._data.move_to_end(profile.guest_id)
            while len(self._data) > self._max:
                self._data.popitem(last=False)

    def delete(self, guest_id: str) -> bool:
        with self._lock:
            return self._data.pop(guest_id, None) is not None


class JSONFileStore:
    def __init__(self, path: str) -> None:
        self._path = Path(path)
        self._path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()

    def _load(self) -> dict[str, Any]:
        try:
            data = json.loads(self._path.read_text(encoding="utf-8") or "{}")
        except FileNotFoundError:
            return {}
        except json.JSONDecodeError:
            data = None
        if isinstance(data, dict):
            return data
        # Keep the damaged file for inspection and carry on with an empty one.
        os.replace(self._path, self._path.with_suffix(self._path.suffix + ".corrupt"))
        log.error("memory_file_corrupt")
        return {}

    def _save(self, data: dict[str, Any]) -> None:
        tmp = self._path.with_suffix(self._path.suffix + ".tmp")
        descriptor = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as file:
            json.dump(data, file, ensure_ascii=False)
        os.replace(tmp, self._path)

    def get(self, guest_id: str) -> GuestProfile | None:
        with self._lock:
            raw = self._load().get(guest_id)
        return GuestProfile.model_validate(raw) if raw else None

    def upsert(self, profile: GuestProfile) -> None:
        with self._lock:
            data = self._load()
            data[profile.guest_id] = profile.model_dump(mode="json")
            self._save(data)

    def delete(self, guest_id: str) -> bool:
        with self._lock:
            data = self._load()
            if guest_id not in data:
                return False
            del data[guest_id]
            self._save(data)
            return True


def build_store(path: str) -> MemoryStore:
    return JSONFileStore(path) if path.strip() else InMemoryStore()
