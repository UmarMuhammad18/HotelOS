"""Model providers over plain HTTP.

One small client covers Groq, Gemini and Anthropic, so the image carries no
provider SDKs and every call obeys the request's time budget. Without a key
`build_llm` returns None and the service answers from its rules.

Model ids were checked against each provider's documentation on 2026-12-30:
  https://console.groq.com/docs/models
  https://ai.google.dev/gemini-api/docs/models
  https://platform.claude.com/docs/en/about-claude/models/overview
"""

from __future__ import annotations

import copy
import json
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from app.config import Settings, get_settings
from app.llm.deadline import remaining_seconds
from app.llm.retry import RetryingLLMClient
from app.utils.logging import get_logger

log = get_logger(__name__)

# Small, fast models: the work is classification and short text.
DEFAULT_MODELS = {
    "groq": "openai/gpt-oss-20b",
    "gemini": "gemini-3.5-flash-lite",
    "anthropic": "claude-haiku-5-5",
}
_RULES_ONLY = {"fake", "rules", "none"}

# Reasoning models count their reasoning against this limit.
_MAX_OUTPUT_TOKENS = 2048
_MAX_CALL_SECONDS = 15.0
_FAILURES_BEFORE_PAUSE = 3
_PAUSE_SECONDS = 30.0


class ModelUnavailable(RuntimeError):
    """The provider failed, refused the request or is paused after failures."""


class LLMClient(Protocol):
    def classify_json(self, system: str, user: str) -> dict[str, Any]: ...
    def reply_text(self, system: str, user: str) -> str: ...
    def ping(self) -> bool: ...


def extract_json(raw: str) -> dict[str, Any]:
    """Parse a JSON object, tolerating prose or code fences around it."""
    try:
        value = json.loads(raw)
    except json.JSONDecodeError:
        start, end = raw.find("{"), raw.rfind("}")
        if start == -1 or end <= start:
            raise ValueError("no JSON object in model output") from None
        try:
            value = json.loads(raw[start : end + 1])
        except json.JSONDecodeError:
            raise ValueError("invalid JSON in model output") from None
    if not isinstance(value, dict):
        raise ValueError("model output is not a JSON object")
    return value


# --- one request builder per provider ----------------------------------------


@dataclass(frozen=True)
class _Request:
    url: str
    headers: dict[str, str]
    body: dict[str, Any]
    read_text: Callable[[dict[str, Any]], str]


def _groq(model: str, key: str, system: str, user: str, as_json: bool) -> _Request:
    body: dict[str, Any] = {
        "model": model,
        "max_completion_tokens": _MAX_OUTPUT_TOKENS,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
    }
    if as_json:
        body["response_format"] = {"type": "json_object"}
    if model.startswith("openai/gpt-oss"):
        body["reasoning_effort"] = "low"
        body["include_reasoning"] = False
    return _Request(
        url="https://api.groq.com/openai/v1/chat/completions",
        headers={"Authorization": f"Bearer {key}"},
        body=body,
        read_text=lambda data: data["choices"][0]["message"]["content"] or "",
    )


def _gemini(model: str, key: str, system: str, user: str, as_json: bool) -> _Request:
    config: dict[str, Any] = {"maxOutputTokens": _MAX_OUTPUT_TOKENS}
    if as_json:
        config["responseMimeType"] = "application/json"
    return _Request(
        url=f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        headers={"x-goog-api-key": key},
        body={
            "system_instruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": config,
        },
        read_text=lambda data: "".join(
            part.get("text", "")
            for part in data["candidates"][0]["content"]["parts"]
            if not part.get("thought")
        ),
    )


def _anthropic(model: str, key: str, system: str, user: str, as_json: bool) -> _Request:
    body: dict[str, Any] = {
        "model": model,
        "max_tokens": _MAX_OUTPUT_TOKENS,
        "system": system,
        "messages": [{"role": "user", "content": user}],
    }
    # Haiku can answer without thinking. Larger current models always think, so
    # ask them for as little as possible.
    if model.startswith("claude-haiku"):
        body["thinking"] = {"type": "disabled"}
    else:
        body["output_config"] = {"effort": "low"}
    return _Request(
        url="https://api.anthropic.com/v1/messages",
        headers={"x-api-key": key, "anthropic-version": "2026-10-21"},
        body=body,
        read_text=lambda data: "".join(
            block["text"] for block in data["content"] if block["type"] == "text"
        ),
    )


_BUILDERS = {"groq": _groq, "gemini": _gemini, "anthropic": _anthropic}


# --- client -------------------------------------------------------------------


class HttpLLM:
    """Calls one provider. After repeated failures it pauses before trying again,
    so an outage does not cost every guest message the full time budget."""

    def __init__(
        self,
        provider: str,
        model: str,
        api_key: str,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.provider = provider
        self.model = model
        self._key = api_key
        self._build = _BUILDERS[provider]
        self._http = httpx.Client(transport=transport)
        self._lock = threading.Lock()
        self._failures = 0
        self._paused_until = 0.0

    def classify_json(self, system: str, user: str) -> dict[str, Any]:
        return extract_json(self._complete(system, user, as_json=True))

    def reply_text(self, system: str, user: str) -> str:
        return self._complete(system, user, as_json=False)

    def ping(self) -> bool:
        try:
            self._complete("You are a health check. Reply with OK.", "ping", as_json=False)
        except ModelUnavailable:
            return False
        return True

    def _complete(self, system: str, user: str, *, as_json: bool) -> str:
        with self._lock:
            if time.monotonic() < self._paused_until:
                raise ModelUnavailable("paused after repeated failures")

        timeout = min(remaining_seconds(_MAX_CALL_SECONDS), _MAX_CALL_SECONDS)
        if timeout <= 0.05:
            raise ModelUnavailable("no time left")
        request = self._build(self.model, self._key, system, user, as_json)
        try:
            response = self._http.post(
                request.url, headers=request.headers, json=request.body, timeout=timeout
            )
        except httpx.HTTPError as error:
            self._record_failure(type(error).__name__)
            raise ModelUnavailable(type(error).__name__) from None
        if response.status_code >= 400:
            self._record_failure(f"http_{response.status_code}")
            raise ModelUnavailable(f"http_{response.status_code}")

        with self._lock:
            self._failures = 0
        try:
            return request.read_text(response.json())
        except (ValueError, KeyError, IndexError, TypeError):
            # ValueError is what RetryingLLMClient treats as "ask again".
            raise ValueError("unexpected response shape") from None

    def _record_failure(self, reason: str) -> None:
        with self._lock:
            self._failures += 1
            paused = self._failures >= _FAILURES_BEFORE_PAUSE
            if paused:
                self._failures = 0
                self._paused_until = time.monotonic() + _PAUSE_SECONDS
        log.warning(
            "model_call_failed",
            extra={"provider": self.provider, "reason": reason, "paused": paused},
        )


class FakeLLM:
    """Test double that returns copies of canned answers."""

    def __init__(self, canned: dict[str, Any] | None = None, text: str = "ok") -> None:
        self._canned = canned or {}
        self._text = text

    def classify_json(self, system: str, user: str) -> dict[str, Any]:
        return copy.deepcopy(self._canned)

    def reply_text(self, system: str, user: str) -> str:
        return self._text

    def ping(self) -> bool:
        return True


def build_llm(settings: Settings | None = None) -> LLMClient | None:
    """Return a client for the configured provider, or None for rules only."""
    s = settings or get_settings()
    keys = {"groq": s.groq_api_key, "gemini": s.gemini_api_key, "anthropic": s.anthropic_api_key}
    provider = s.llm_provider.strip().lower()

    if provider in _RULES_ONLY:
        log.info("rules_only", extra={"reason": "configured"})
        return None
    if not provider:
        provider = next((name for name, key in keys.items() if key.strip()), "")
        if not provider:
            log.info("rules_only", extra={"reason": "no_api_key"})
            return None
    if provider not in keys:
        log.warning("rules_only", extra={"reason": "unknown_provider"})
        return None
    if not keys[provider].strip():
        log.warning("rules_only", extra={"reason": "no_api_key", "provider": provider})
        return None

    model = s.llm_model.strip() or DEFAULT_MODELS[provider]
    log.info("model_configured", extra={"provider": provider, "model": model})
    return RetryingLLMClient(HttpLLM(provider, model, keys[provider].strip()))
