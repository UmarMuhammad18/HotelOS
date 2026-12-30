"""HTTP routes. The wire format is described in docs/CONTRACT.md."""

from __future__ import annotations

import asyncio
import contextvars
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status

from app import __version__
from app.advice.handover import HandoverRequest, HandoverResponse, write_handover
from app.advice.predict import PredictRequest, PredictResponse, predict
from app.agents.orchestrator import Orchestrator
from app.agents.replies import reply
from app.api.auth import require_auth
from app.api.schemas import (
    AdviseRequest,
    DeepHealthResponse,
    EmergencyRequest,
    ForgetGuestResponse,
    GuestMemoryResponse,
    HealthResponse,
    PlanResponse,
    TaskStatusRequest,
    UpsertGuestRequest,
)
from app.config import get_settings
from app.llm.deadline import Deadline
from app.models import AgentEvent, AgentEventType, EventChannel, HotelEvent, Plan
from app.safety import looks_like_emergency
from app.utils.idempotency import IdempotencyCache
from app.utils.rate_limit import RateLimiter
from app.utils.tracing import get_trace_id

public_router = APIRouter(prefix="/v1")
# Every route added to this router needs the token.
router = APIRouter(prefix="/v1", dependencies=[Depends(require_auth)])

_MIN_BUDGET_MS, _MAX_BUDGET_MS = 200, 30_000

# Requests that wait for a model run here. Emergencies use the default executor,
# so they never queue behind a slow provider.
_waiting = ThreadPoolExecutor(max_workers=64, thread_name_prefix="advise")


class Services:
    """What the routes need, created once per app."""

    def __init__(self, orchestrator: Orchestrator, rate_limit_per_minute: int) -> None:
        self.orchestrator = orchestrator
        self.idempotency: IdempotencyCache[Plan] = IdempotencyCache()
        self.limiter = RateLimiter(rate_limit_per_minute)


def get_services(request: Request) -> Services:
    services: Services = request.app.state.services
    return services


def get_deadline(
    x_advisor_budget_ms: Annotated[
        str | None,
        Header(description="Milliseconds the caller will wait. 200 to 30000."),
    ] = None,
) -> Deadline:
    """Start the clock. A malformed value means the default, not an error."""
    milliseconds = get_settings().advisor_budget_ms
    if x_advisor_budget_ms and x_advisor_budget_ms.strip().isdecimal():
        milliseconds = min(max(int(x_advisor_budget_ms), _MIN_BUDGET_MS), _MAX_BUDGET_MS)
    return Deadline(milliseconds / 1000)


ServicesDep = Annotated[Services, Depends(get_services)]
DeadlineDep = Annotated[Deadline, Depends(get_deadline)]
IdempotencyKey = Annotated[str | None, Header(alias="Idempotency-Key", max_length=200)]


def limit_rate(request: Request, services: ServicesDep) -> None:
    # The peer address, not X-Forwarded-For: the caller could set that to anything.
    host = request.client.host if request.client else "unknown"
    if not services.limiter.check(host):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail="rate limit exceeded",
            headers={"Retry-After": "60"},
        )


async def _in_thread[T](pool: ThreadPoolExecutor | None, call: Callable[[], T]) -> T:
    context = contextvars.copy_context()
    return await asyncio.get_running_loop().run_in_executor(pool, context.run, call)


async def _plan_once(
    services: Services,
    route: str,
    key: str | None,
    pool: ThreadPoolExecutor | None,
    build: Callable[[], Plan],
) -> PlanResponse:
    async def run() -> Plan:
        return await _in_thread(pool, build)

    if not key:
        return PlanResponse(plan=await run())
    return PlanResponse(plan=await services.idempotency.get_or_run(f"{route}:{key}", run))


@public_router.get("/health")
def health() -> HealthResponse:
    """Liveness. Does not call the model provider."""
    return HealthResponse(version=__version__, ts=int(time.time()))


@router.get("/health/deep")
def health_deep(services: ServicesDep) -> DeepHealthResponse:
    """Send the provider a tiny prompt. Costs a model call, so do not poll it."""
    llm = services.orchestrator.llm
    reachable = llm is not None and llm.ping()
    return DeepHealthResponse(
        status="degraded" if llm is not None and not reachable else "ok",
        mode="rules" if llm is None else "model",
        llm_reachable=reachable,
        timestamp=int(time.time()),
    )


@router.post("/events", dependencies=[Depends(limit_rate)])
async def advise_event(
    body: AdviseRequest,
    services: ServicesDep,
    deadline: DeadlineDep,
    idempotency_key: IdempotencyKey = None,
) -> PlanResponse:
    """Classify a message and return the plan for hotelos-api to carry out."""
    return await _plan_once(
        services,
        "events",
        idempotency_key,
        None if looks_like_emergency(body.event.text) else _waiting,
        lambda: services.orchestrator.build_plan(body.event, body.stay, deadline),
    )


@router.post("/emergency")
async def advise_emergency(
    body: EmergencyRequest, services: ServicesDep, idempotency_key: IdempotencyKey = None
) -> PlanResponse:
    """Panic button or sensor. Never calls a model and is never rate limited."""
    event = HotelEvent(
        channel=EventChannel.SENSOR,
        reservation_id=body.stay.reservation_id,
        room_number=body.stay.room_number,
        guest_id=body.stay.guest.guest_id,
        text=f"{body.source}: {body.details}" if body.details else body.source,
    )
    return await _plan_once(
        services,
        "emergency",
        idempotency_key,
        None,
        lambda: services.orchestrator.build_emergency_plan(event, body.stay),
    )


_STATUS_EVENTS = {
    "in_progress": (AgentEventType.EXECUTION, "Work started on task {id}"),
    "completed": (AgentEventType.SUCCESS, "Task {id} complete"),
    "cancelled": (AgentEventType.ALERT, "Task {id} cancelled"),
}


@router.post("/tasks/status")
def advise_task_status(body: TaskStatusRequest) -> PlanResponse:
    """Return the feed event and guest message for a status change."""
    plan = Plan(intent="task_status_change", trace_id=get_trace_id() or None)
    if body.status in _STATUS_EVENTS:
        kind, message = _STATUS_EVENTS[body.status]
        plan.events = [
            AgentEvent(
                agent="Orchestrator",
                type=kind,
                message=message.format(id=body.task_id),
                room=body.stay.room_number,
            )
        ]
        plan.guest_reply = reply(body.status, body.stay.guest.language)
    return PlanResponse(plan=plan)


@router.post("/handover", dependencies=[Depends(limit_rate)])
async def handover(
    body: HandoverRequest, services: ServicesDep, deadline: DeadlineDep
) -> HandoverResponse:
    """Write a shift handover note from structured facts."""
    llm = services.orchestrator.llm
    return await _in_thread(_waiting, lambda: write_handover(body, llm, deadline))


@router.post("/predict", dependencies=[Depends(limit_rate)])
async def predict_needs(
    body: PredictRequest, services: ServicesDep, deadline: DeadlineDep
) -> PredictResponse:
    """Propose things a returning guest may want. A person decides on each one."""
    llm = services.orchestrator.llm
    return await _in_thread(_waiting, lambda: predict(body, llm, deadline))


@router.post("/guests")
def upsert_guest(body: UpsertGuestRequest, services: ServicesDep) -> GuestMemoryResponse:
    return GuestMemoryResponse(
        profile=services.orchestrator.memory.upsert_from_reservation(body.profile)
    )


@router.get("/guests/{guest_id}/memory")
def get_guest_memory(guest_id: str, services: ServicesDep) -> GuestMemoryResponse:
    return GuestMemoryResponse(profile=services.orchestrator.memory.get_profile(guest_id))


@router.delete("/guests/{guest_id}")
def forget_guest(
    guest_id: str,
    services: ServicesDep,
    confirm: Annotated[bool, Query(description="Must be true.")] = False,
) -> ForgetGuestResponse:
    """Erase what is remembered about a guest."""
    if not confirm:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="Pass confirm=true to erase this guest's data."
        )
    return ForgetGuestResponse(
        guest_id=guest_id, deleted=services.orchestrator.memory.forget(guest_id)
    )
