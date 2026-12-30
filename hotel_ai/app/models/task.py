"""Departments, priorities and the action a department is asked to take."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field


class Department(StrEnum):
    FRONT_DESK = "front_desk"
    HOUSEKEEPING = "housekeeping"
    CONCIERGE = "concierge"
    MAINTENANCE = "maintenance"
    FOOD_BEVERAGE = "food_beverage"
    GUEST_RELATIONS = "guest_relations"
    REVENUE = "revenue"
    SECURITY = "security"
    RESERVATIONS = "reservations"
    ACCESSIBILITY = "accessibility"
    SPA = "spa"
    LAUNDRY = "laundry"
    VALET = "valet"


class Priority(StrEnum):
    LOW = "low"
    NORMAL = "normal"
    HIGH = "high"
    URGENT = "urgent"
    EMERGENCY = "emergency"  # life safety only


class DepartmentAction(BaseModel):
    """One piece of work for one department. An event can need several."""

    department: Department
    summary: str
    details: str = ""
    priority: Priority = Priority.NORMAL
    requires_coordination_with: list[Department] = Field(default_factory=list)
