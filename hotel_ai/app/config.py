"""Settings, read from the environment (or a local .env file)."""

from __future__ import annotations

from functools import lru_cache
from typing import Annotated

from pydantic import BeforeValidator, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_LOCAL_ENVIRONMENTS = {"development", "test"}
_PLACEHOLDER_TOKENS = {"replace-me", "changeme", "change-me", "secret", "token"}
MIN_TOKEN_LENGTH = 16

# docker compose passes unset variables as "", which should mean "use the default".
Number = Annotated[int, BeforeValidator(lambda v: v.strip() if isinstance(v, str) else v)]


class ConfigurationError(RuntimeError):
    """The service refuses to start with this configuration."""


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore", env_ignore_empty=True
    )

    # Anything other than "development" or "test" is treated as production.
    environment: str = Field(default="production", alias="ENVIRONMENT")
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")
    internal_api_token: str = Field(default="", alias="INTERNAL_API_TOKEN", repr=False)

    # Model provider. Empty means "whichever key is set"; no key means rules only.
    llm_provider: str = Field(default="", alias="LLM_PROVIDER")
    llm_model: str = Field(default="", alias="LLM_MODEL")
    groq_api_key: str = Field(default="", alias="GROQ_API_KEY", repr=False)
    gemini_api_key: str = Field(default="", alias="GEMINI_API_KEY", repr=False)
    anthropic_api_key: str = Field(default="", alias="ANTHROPIC_API_KEY", repr=False)

    # How long a request may take when the caller does not send X-Advisor-Budget-Ms.
    # Keep it below PYTHON_ADVISOR_TIMEOUT_MS in hotelos-api (2500 by default).
    advisor_budget_ms: Number = Field(default=2000, ge=200, le=30000, alias="ADVISOR_BUDGET_MS")

    # Empty keeps guest memory in this process only, so nothing is written to disk.
    guest_memory_path: str = Field(default="", alias="GUEST_MEMORY_PATH")

    quiet_hours_start: Number = Field(default=22, ge=0, le=23, alias="QUIET_HOURS_START")
    quiet_hours_end: Number = Field(default=7, ge=0, le=23, alias="QUIET_HOURS_END")
    repeat_issue_window_hours: Number = Field(default=24, ge=1, alias="REPEAT_ISSUE_WINDOW_HOURS")
    repeat_issue_threshold: Number = Field(default=2, ge=1, alias="REPEAT_ISSUE_THRESHOLD")

    # Per calling host. hotelos-api is one host, so this covers the whole hotel.
    rate_limit_per_minute: Number = Field(default=600, ge=0, alias="RATE_LIMIT_PER_MINUTE")

    @property
    def is_local(self) -> bool:
        return self.environment.strip().lower() in _LOCAL_ENVIRONMENTS

    def check(self) -> None:
        """Raise ConfigurationError rather than run without authentication."""
        if self.is_local:
            return
        token = self.internal_api_token.strip()
        if not token:
            raise ConfigurationError(
                "INTERNAL_API_TOKEN is not set. Set it to the same value as "
                "PYTHON_ADVISOR_TOKEN in hotelos-api, or set ENVIRONMENT=development "
                "to run locally without authentication."
            )
        if token.lower() in _PLACEHOLDER_TOKENS or len(token) < MIN_TOKEN_LENGTH:
            raise ConfigurationError(
                f"INTERNAL_API_TOKEN must be at least {MIN_TOKEN_LENGTH} random characters."
            )


@lru_cache
def get_settings() -> Settings:
    return Settings()
