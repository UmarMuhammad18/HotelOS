"""Provider requests, failure handling and provider selection."""

import json

import httpx
import pytest

from app.config import Settings
from app.llm.client import DEFAULT_MODELS, HttpLLM, ModelUnavailable, build_llm, extract_json

_ANSWERS = {
    "groq": {"choices": [{"message": {"content": '{"ok": true}'}}]},
    "gemini": {
        "candidates": [
            {"content": {"parts": [{"text": "hidden", "thought": True}, {"text": '{"ok": true}'}]}}
        ]
    },
    "anthropic": {
        "content": [{"type": "thinking", "thinking": ""}, {"type": "text", "text": '{"ok": true}'}]
    },
}


def _client(provider, handler, model=None):
    return HttpLLM(
        provider, model or DEFAULT_MODELS[provider], "key-123", httpx.MockTransport(handler)
    )


@pytest.mark.parametrize("provider", list(DEFAULT_MODELS))
def test_request_and_answer(provider):
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json=_ANSWERS[provider])

    assert _client(provider, handler).classify_json("rules", "message") == {"ok": True}
    [request] = seen
    assert "key-123" not in str(request.url)
    assert any("key-123" in v for v in request.headers.values())
    body = request.content.decode()
    assert "rules" in body and "message" in body
    # Current models reject or ignore sampling parameters.
    assert "temperature" not in body


def test_anthropic_thinking_depends_on_the_model():
    bodies = []

    def handler(request):
        bodies.append(json.loads(request.content))
        return httpx.Response(200, json=_ANSWERS["anthropic"])

    _client("anthropic", handler).reply_text("s", "u")
    _client("anthropic", handler, "claude-sonnet-5-6").reply_text("s", "u")
    assert bodies[0]["thinking"] == {"type": "disabled"}
    assert "thinking" not in bodies[1]
    assert bodies[1]["output_config"] == {"effort": "low"}


@pytest.mark.parametrize("status", [401, 404, 429, 500])
def test_provider_errors_do_not_leak_the_response(status):
    llm = _client("groq", lambda r: httpx.Response(status, text="guest said something private"))
    with pytest.raises(ModelUnavailable) as error:
        llm.reply_text("s", "u")
    assert "private" not in str(error.value)
    assert llm.ping() is False


def test_pauses_after_repeated_failures(monkeypatch):
    calls = []
    now = [1000.0]
    monkeypatch.setattr("app.llm.client.time.monotonic", lambda: now[0])

    def handler(request):
        calls.append(request)
        raise httpx.ConnectError("down")

    llm = _client("groq", handler)
    for _ in range(6):
        with pytest.raises(ModelUnavailable):
            llm.reply_text("s", "u")
    assert len(calls) == 3
    now[0] += 31
    with pytest.raises(ModelUnavailable):
        llm.reply_text("s", "u")
    assert len(calls) == 4


@pytest.mark.parametrize("body", ["[]", "{}", "not json", '{"choices": []}'])
def test_unexpected_shape_is_a_value_error(body):
    with pytest.raises(ValueError):
        _client("groq", lambda r: httpx.Response(200, text=body)).classify_json("s", "u")


@pytest.mark.parametrize("raw", ['{"a": 1}', '```json\n{"a": 1}\n```', 'Sure: {"a": 1} done'])
def test_extract_json(raw):
    assert extract_json(raw) == {"a": 1}


@pytest.mark.parametrize("raw", ["", "none", "{", "[1]", '{"a": }'])
def test_extract_json_rejects(raw):
    with pytest.raises(ValueError):
        extract_json(raw)


@pytest.mark.parametrize(
    "env",
    [
        {},
        {"LLM_PROVIDER": "fake", "GROQ_API_KEY": "k"},
        {"LLM_PROVIDER": "groq"},
        {"LLM_PROVIDER": "gemini", "GEMINI_API_KEY": "  "},
        {"LLM_PROVIDER": "nonsense", "GROQ_API_KEY": "k"},
    ],
)
def test_no_usable_key_means_rules(monkeypatch, env):
    monkeypatch.delenv("LLM_PROVIDER")
    assert build_llm(Settings(**env)) is None


@pytest.mark.parametrize("provider", list(DEFAULT_MODELS))
def test_provider_is_found_from_its_key(monkeypatch, provider):
    monkeypatch.delenv("LLM_PROVIDER")
    llm = build_llm(Settings(**{f"{provider.upper()}_API_KEY": "k"}))
    assert (llm.inner.provider, llm.inner.model) == (provider, DEFAULT_MODELS[provider])


def test_model_can_be_set():
    s = Settings(LLM_PROVIDER="anthropic", ANTHROPIC_API_KEY="k", LLM_MODEL="claude-sonnet-5-6")
    assert build_llm(s).inner.model == "claude-sonnet-5-6"


def test_keys_are_not_in_the_settings_repr():
    assert "hunter2" not in repr(Settings(GROQ_API_KEY="hunter2", INTERNAL_API_TOKEN="hunter2"))
