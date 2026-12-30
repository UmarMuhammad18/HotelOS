"""The bearer token check, and refusing to start without a token."""

from __future__ import annotations

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api.auth import require_auth
from app.config import ConfigurationError, Settings
from app.main import create_app

GOOD_TOKEN = "a-long-random-token-0123"


def _patch_token(monkeypatch, token: str, environment: str = "development"):
    fake_settings = Settings(INTERNAL_API_TOKEN=token, ENVIRONMENT=environment)
    monkeypatch.setattr("app.api.auth.get_settings", lambda: fake_settings)


def test_dev_mode_bypasses_auth(monkeypatch):
    _patch_token(monkeypatch, "")
    require_auth(authorization="")
    require_auth(authorization="garbage")


def test_correct_bearer_token_passes(monkeypatch):
    _patch_token(monkeypatch, "secret-xyz")
    require_auth(authorization="Bearer secret-xyz")


@pytest.mark.parametrize("scheme", ["Bearer", "bearer", "BEARER", "BeArEr"])
def test_scheme_is_case_insensitive(monkeypatch, scheme):
    _patch_token(monkeypatch, "secret-xyz")
    require_auth(authorization=f"{scheme} secret-xyz")


def test_token_whitespace_is_stripped(monkeypatch):
    _patch_token(monkeypatch, "secret-xyz")
    require_auth(authorization="Bearer  secret-xyz  ")


def test_wrong_token_rejected(monkeypatch):
    _patch_token(monkeypatch, "secret-xyz")
    with pytest.raises(HTTPException) as exc:
        require_auth(authorization="Bearer wrong")
    assert exc.value.status_code == 401


def test_missing_header_rejected(monkeypatch):
    _patch_token(monkeypatch, "secret-xyz")
    with pytest.raises(HTTPException) as exc:
        require_auth(authorization="")
    assert exc.value.status_code == 401


def test_wrong_scheme_rejected(monkeypatch):
    _patch_token(monkeypatch, "secret-xyz")
    with pytest.raises(HTTPException) as exc:
        require_auth(authorization="Basic secret-xyz")
    assert exc.value.status_code == 401


def test_token_only_no_scheme_rejected(monkeypatch):
    _patch_token(monkeypatch, "secret-xyz")
    with pytest.raises(HTTPException) as exc:
        require_auth(authorization="secret-xyz")
    assert exc.value.status_code == 401


def test_non_ascii_token_is_rejected_not_an_error(monkeypatch):
    _patch_token(monkeypatch, "secret-xyz")
    with pytest.raises(HTTPException) as exc:
        require_auth(authorization="Bearer s\u00e9cret")
    assert exc.value.status_code == 401


def test_empty_token_never_opens_production(monkeypatch):
    _patch_token(monkeypatch, "", environment="production")
    for header in ("", "Bearer ", "Bearer x"):
        with pytest.raises(HTTPException):
            require_auth(authorization=header)


@pytest.mark.parametrize("environment", ["production", "staging", "", "Prod"])
@pytest.mark.parametrize("token", ["", "   ", "replace-me", "short"])
def test_refuses_to_start_without_a_real_token(monkeypatch, environment, token):
    monkeypatch.setenv("ENVIRONMENT", environment)
    monkeypatch.setenv("INTERNAL_API_TOKEN", token)
    with pytest.raises(ConfigurationError):
        create_app()


def test_production_is_the_default(monkeypatch):
    monkeypatch.delenv("ENVIRONMENT")
    with pytest.raises(ConfigurationError):
        create_app()


def _all_routes(app):
    """Every method and path in the schema, with path parameters filled in."""
    for path, methods in app.openapi()["paths"].items():
        for method in methods:
            yield method.upper(), path.replace("{guest_id}", "g1")


def test_every_route_except_health_needs_the_token(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("INTERNAL_API_TOKEN", GOOD_TOKEN)
    app = create_app()
    client = TestClient(app)
    routes = list(_all_routes(app))
    assert len(routes) >= 10
    for method, path in routes:
        status = client.request(method, path).status_code
        assert status == (200 if path == "/v1/health" else 401), f"{method} {path}"
    assert client.get("/docs").status_code == 404
    assert client.get("/openapi.json").status_code == 404
    assert (
        client.get(
            "/v1/guests/g1/memory", headers={"Authorization": f"Bearer {GOOD_TOKEN}"}
        ).status_code
        == 200
    )
