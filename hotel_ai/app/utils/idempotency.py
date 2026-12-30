"""Return the first answer again when a caller retries with the same key.

Held in this process. A retry that lands on another replica is computed again.
"""

from __future__ import annotations

import asyncio
import threading
import time
from collections import OrderedDict
from collections.abc import Awaitable, Callable


class IdempotencyCache[T]:
    """Bounded cache whose entries expire."""

    def __init__(self, ttl_seconds: int = 300, max_entries: int = 10_000) -> None:
        if ttl_seconds <= 0:
            raise ValueError("ttl_seconds must be positive")
        if max_entries <= 0:
            raise ValueError("max_entries must be positive")
        self._ttl = ttl_seconds
        self._max = max_entries
        self._lock = threading.Lock()
        self._data: OrderedDict[str, tuple[float, T]] = OrderedDict()
        self._running: dict[str, asyncio.Task[T]] = {}

    def get(self, key: str) -> T | None:
        with self._lock:
            entry = self._data.get(key)
            if entry is None:
                return None
            stored_at, value = entry
            if time.monotonic() - stored_at > self._ttl:
                del self._data[key]
                return None
            return value

    def put(self, key: str, value: T) -> None:
        with self._lock:
            self._data[key] = (time.monotonic(), value)
            self._data.move_to_end(key)
            while len(self._data) > self._max:
                self._data.popitem(last=False)

    async def get_or_run(self, key: str, build: Callable[[], Awaitable[T]]) -> T:
        """Return the stored value, join a build already running, or start one.

        The build is shielded: when the first caller disconnects, its retry
        still gets the answer instead of dispatching the work twice.
        """
        cached = self.get(key)
        if cached is not None:
            return cached
        task = self._running.get(key)
        if task is None:

            async def run() -> T:
                try:
                    value = await build()
                    self.put(key, value)
                    return value
                finally:
                    self._running.pop(key, None)

            task = asyncio.create_task(run())
            self._running[key] = task
        return await asyncio.shield(task)

    def clear(self) -> None:
        with self._lock:
            self._data.clear()

    def __len__(self) -> int:
        with self._lock:
            return len(self._data)
