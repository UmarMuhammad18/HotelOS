"""Ask the model again when it answers with something unusable.

A provider can return 200 with broken JSON or no actions. That is worth another
try while there is time left. Transport failures are not retried here: the
caller falls back to rules, which is quicker and always works.
"""

from __future__ import annotations

import time
from typing import Any, Protocol

from app.llm.deadline import remaining_seconds
from app.utils.logging import get_logger

log = get_logger(__name__)

# Below this a second attempt would only delay the fallback.
_MIN_SECONDS_FOR_RETRY = 0.75


class _Client(Protocol):
    def classify_json(self, system: str, user: str) -> dict[str, Any]: ...
    def reply_text(self, system: str, user: str) -> str: ...
    def ping(self) -> bool: ...


def _has_actions(data: Any) -> bool:
    return (
        isinstance(data, dict) and isinstance(data.get("actions"), list) and bool(data["actions"])
    )


class RetryingLLMClient:
    def __init__(self, inner: _Client, attempts: int = 2, backoff_seconds: float = 0.1) -> None:
        if attempts < 1:
            raise ValueError("attempts must be >= 1")
        if backoff_seconds < 0:
            raise ValueError("backoff_seconds must be >= 0")
        self.inner = inner
        self._attempts = attempts
        self._backoff = backoff_seconds

    def classify_json(self, system: str, user: str) -> dict[str, Any]:
        attempt = 1
        while True:
            try:
                data = self.inner.classify_json(system=system, user=user)
                if _has_actions(data):
                    return data
                raise ValueError("model output has no actions")
            except ValueError as error:
                log.warning("model_output_unusable", extra={"attempt": attempt})
                delay = self._backoff * 2 ** (attempt - 1)
                time_left = remaining_seconds(default=60.0) - delay
                if attempt >= self._attempts or time_left < _MIN_SECONDS_FOR_RETRY:
                    raise error
                time.sleep(delay)
                attempt += 1

    def reply_text(self, system: str, user: str) -> str:
        return self.inner.reply_text(system=system, user=user)

    def ping(self) -> bool:
        return self.inner.ping()
