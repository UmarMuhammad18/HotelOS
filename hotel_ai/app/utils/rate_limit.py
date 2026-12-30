"""Sliding 60-second rate limiter, held in this process."""

from __future__ import annotations

import time
from collections import deque
from threading import Lock

_MAX_KEYS = 10_000


class RateLimiter:
    """Allow `max_per_minute` hits per key. 0 disables the limiter."""

    def __init__(self, max_per_minute: int = 600) -> None:
        if max_per_minute < 0:
            raise ValueError("max_per_minute must be >= 0")
        self.max_per_minute = max_per_minute
        self._hits: dict[str, deque[float]] = {}
        self._lock = Lock()

    @property
    def enabled(self) -> bool:
        return self.max_per_minute > 0

    def check(self, key: str) -> bool:
        if not self.enabled:
            return True
        now = time.monotonic()
        with self._lock:
            if key not in self._hits and len(self._hits) >= _MAX_KEYS:
                self._drop_idle(now)
            hits = self._hits.setdefault(key, deque())
            while hits and hits[0] < now - 60.0:
                hits.popleft()
            if len(hits) >= self.max_per_minute:
                return False
            hits.append(now)
            return True

    def _drop_idle(self, now: float) -> None:
        idle = [k for k, hits in self._hits.items() if not hits or hits[-1] < now - 60.0]
        for key in idle:
            del self._hits[key]

    def reset(self, key: str | None = None) -> None:
        """Clear one key, or all keys when key is None."""
        with self._lock:
            if key is None:
                self._hits.clear()
            else:
                self._hits.pop(key, None)
