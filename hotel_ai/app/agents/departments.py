"""How each department appears in a plan."""

from __future__ import annotations

from dataclasses import dataclass

from app.models import (
    AgentEvent,
    AgentEventType,
    Department,
    DepartmentAction,
    Priority,
    StayContext,
    ToolCall,
)


@dataclass(frozen=True)
class DepartmentSpec:
    display_name: str
    task_prefix: str
    # Key into replies.REPLIES. None means this department never replies in chat.
    reply: str | None


# Display names and task prefixes are part of the contract with hotelos-api.
DEPARTMENTS: dict[Department, DepartmentSpec] = {
    Department.FRONT_DESK: DepartmentSpec("Front Desk AI", "front_desk", "team"),
    Department.HOUSEKEEPING: DepartmentSpec("Housekeeping AI", "", "housekeeping"),
    Department.CONCIERGE: DepartmentSpec("Concierge AI", "concierge", "team"),
    Department.MAINTENANCE: DepartmentSpec("Maintenance AI", "", "maintenance"),
    Department.FOOD_BEVERAGE: DepartmentSpec("Room Service AI", "room_service", "food"),
    Department.GUEST_RELATIONS: DepartmentSpec("Guest Experience", "guest_relations", "recovery"),
    Department.SECURITY: DepartmentSpec("Security AI", "security", "security"),
    Department.ACCESSIBILITY: DepartmentSpec(
        "Accessibility AI", "accessibility_assistance", "team"
    ),
    Department.REVENUE: DepartmentSpec("Revenue AI", "revenue_opportunity", None),
    Department.RESERVATIONS: DepartmentSpec("Reservations AI", "reservations", "team"),
    Department.SPA: DepartmentSpec("Spa AI", "spa", "team"),
    Department.LAUNDRY: DepartmentSpec("Housekeeping AI", "", "housekeeping"),
    Department.VALET: DepartmentSpec("Concierge AI", "concierge", "team"),
}


def plan_action(action: DepartmentAction, stay: StayContext) -> tuple[list[AgentEvent], ToolCall]:
    """Turn one action into feed events and the call that creates its task."""
    spec = DEPARTMENTS[action.department]
    room = stay.room_number
    priority = action.priority.value

    if action.priority == Priority.EMERGENCY:
        kind = AgentEventType.EMERGENCY
    elif action.department in (Department.SECURITY, Department.ACCESSIBILITY):
        kind = AgentEventType.ALERT
    else:
        kind = AgentEventType.DECISION
    event = AgentEvent(
        agent=spec.display_name,
        type=kind,
        message=f"{action.summary} (room {room})",
        details=action.details,
        priority=priority,
        room=room,
    )

    # `department`, `title`, `details` and `priority` are on every call so the
    # caller never has to take taskType apart.
    common = {
        "roomNumber": room,
        "priority": priority,
        "department": action.department.value,
        "title": action.summary,
        "details": action.details,
    }
    if action.department == Department.MAINTENANCE:
        name = "createMaintenanceTicket"
        args = {**common, "issueDescription": action.summary}
        done = f"Maintenance ticket created for room {room}"
    else:
        name = "assignTask"
        prefix = f"{spec.task_prefix}: " if spec.task_prefix else ""
        args = {**common, "taskType": f"{prefix}{action.summary}"}
        done = f"{spec.display_name.removesuffix(' AI')} task created for room {room}"

    call = ToolCall(
        tool=name,
        args=args,
        broadcast_on_success=AgentEvent(
            agent=spec.display_name,
            type=AgentEventType.EXECUTION if kind == AgentEventType.DECISION else kind,
            message=done,
            details=action.details,
            priority=priority,
            room=room,
        ),
    )
    return [event], call
