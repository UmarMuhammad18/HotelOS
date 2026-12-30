"""Application entry point: `uvicorn app.main:app`."""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app import __version__
from app.agents.orchestrator import Orchestrator
from app.api.routes import Services, public_router, router
from app.config import get_settings
from app.llm.client import LLMClient, build_llm
from app.memory.guest_memory import GuestMemory
from app.memory.store import build_store
from app.utils.logging import setup_logging
from app.utils.tracing import RequestMiddleware


async def _validation_error(_: Request, error: Exception) -> JSONResponse:
    """Name the bad fields without echoing their contents back."""
    assert isinstance(error, RequestValidationError)
    problems = [{"loc": list(e["loc"]), "msg": e["msg"], "type": e["type"]} for e in error.errors()]
    return JSONResponse({"detail": problems}, status_code=422)


def create_app(llm: LLMClient | None = None) -> FastAPI:
    """Build the app. `llm` replaces the configured provider in tests."""
    settings = get_settings()
    settings.check()
    setup_logging()

    # The interactive docs cannot send the token check first, so they are local only.
    app = FastAPI(
        title="HotelOS advisor",
        version=__version__,
        docs_url="/docs" if settings.is_local else None,
        redoc_url=None,
        openapi_url="/openapi.json" if settings.is_local else None,
    )
    app.state.services = Services(
        Orchestrator(
            llm=llm or build_llm(settings),
            memory=GuestMemory(build_store(settings.guest_memory_path)),
        ),
        rate_limit_per_minute=settings.rate_limit_per_minute,
    )
    app.add_middleware(RequestMiddleware)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.include_router(public_router)
    app.include_router(router)
    return app


app = create_app()
