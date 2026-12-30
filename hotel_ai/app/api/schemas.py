"""Request and response bodies. Documented in docs/CONTRACT.md."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.models import GuestProfile, HotelEvent, Plan, StayContext


class AdviseRequest(BaseModel):
    event: HotelEvent
    stay: StayContext


class PlanResponse(BaseModel):
    plan: Plan


class TaskStatusRequest(BaseModel):
    task_id: str = Field(max_length=200)
    status: Literal["pending", "assigned", "in_progress", "completed", "cancelled"]
    stay: StayContext
    note: str | None = None


class EmergencyRequest(BaseModel):
    stay: StayContext
    source: str = Field(max_length=200)
    details: str = ""


class UpsertGuestRequest(BaseModel):
    profile: GuestProfile


class GuestMemoryResponse(BaseModel):
    profile: GuestProfile | None


class ForgetGuestResponse(BaseModel):
    guest_id: str
    deleted: bool


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    version: str
    ts: int


class DeepHealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    mode: Literal["model", "rules"]
    llm_reachable: bool
    timestamp: int
