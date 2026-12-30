"""Set the environment before app.main is imported, and keep .env out of tests."""

import os

os.environ.update(ENVIRONMENT="test", LLM_PROVIDER="fake", INTERNAL_API_TOKEN="")
for _name in ("GROQ_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY", "GUEST_MEMORY_PATH"):
    os.environ.pop(_name, None)

import pytest  # noqa: E402

from app.config import Settings, get_settings  # noqa: E402

Settings.model_config["env_file"] = None


@pytest.fixture(autouse=True)
def _fresh_settings():
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
