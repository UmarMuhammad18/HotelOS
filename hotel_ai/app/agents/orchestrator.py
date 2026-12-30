"""Turns a guest or system event into a Plan.

Order of decisions:
  1. Emergencies are matched by pattern and dispatched without a model.
  2. The model classifies the message, inside the caller's time budget.
  3. If there is no model, or it fails, keyword rules classify it instead.
  4. Policy written in code sets priorities and adds departments. The model
     cannot lower an emergency, choose a room or name a tool.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.agents.classify_prompt import CLASSIFY_SYSTEM
from app.agents.departments import DEPARTMENTS, plan_action
from app.agents.replies import reply
from app.agents.rules import Classification, classify_by_rules, is_thanks
from app.config import get_settings
from app.llm.client import LLMClient
from app.llm.deadline import Deadline, call_within
from app.llm.validate import normalize_classify_result
from app.memory.guest_memory import GuestMemory, decode_request
from app.models import (
    AgentEvent,
    AgentEventType,
    Department,
    DepartmentAction,
    GuestProfile,
    GuestReply,
    HotelEvent,
    MemoryUpdate,
    MobilityAid,
    Plan,
    Priority,
    StayContext,
)
from app.safety import looks_abusive, looks_like_emergency, looks_like_self_harm, untrusted
from app.safety.text import one_line
from app.utils.logging import get_logger
from app.utils.tracing import get_trace_id

log = get_logger(__name__)

_PRIORITY_ORDER = [
    Priority.LOW,
    Priority.NORMAL,
    Priority.HIGH,
    Priority.URGENT,
    Priority.EMERGENCY,
]
_TRIAGE_BELOW = 0.55
_PROBLEM_INTENTS = ("issue", "complaint", "problem", "fault")
_QUIET_DEFERRABLE = frozenset(
    {Department.HOUSEKEEPING, Department.LAUNDRY, Department.SPA, Department.REVENUE}
)
_ACCESS_WORDS = (
    "elevator",
    "lift",
    "stairs",
    "stairwell",
    "evacuat",
    "drill",
    "alarm",
    "change room",
    "move room",
    "wheelchair",
    "walker",
    "service animal",
    "can't reach",
    "can't get to",
)


def _minutes(clock_time: str | None, default_hour: int) -> int:
    """ "22:30" as minutes since midnight, or the default hour if it is unusable."""
    hours, _, minutes = (clock_time or "").strip().partition(":")
    if hours.isdecimal() and minutes.isdecimal() and int(hours) < 24 and int(minutes) < 60:
        return int(hours) * 60 + int(minutes)
    return default_hour * 60


def in_quiet_hours(now: datetime, stay: StayContext) -> bool:
    """Is it quiet hours at the hotel? False when the hotel's timezone is unknown."""
    if not stay.hotel_timezone:
        return False
    try:
        local = now.astimezone(ZoneInfo(stay.hotel_timezone))
    except (ZoneInfoNotFoundError, ValueError, OSError):
        log.warning("unknown_hotel_timezone")
        return False
    settings = get_settings()
    start = _minutes(stay.quiet_hours_start, settings.quiet_hours_start)
    end = _minutes(stay.quiet_hours_end, settings.quiet_hours_end)
    minute = local.hour * 60 + local.minute
    if start <= end:
        return start <= minute < end
    return minute >= start or minute < end


class Orchestrator:
    def __init__(
        self,
        llm: LLMClient | None,
        memory: GuestMemory,
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self.llm = llm
        self.memory = memory
        self.clock = clock

    # --- entry points ---------------------------------------------------------

    def build_plan(
        self, event: HotelEvent, stay: StayContext, deadline: Deadline | None = None
    ) -> Plan:
        """Plan the response to one event. Always returns a plan to act on."""
        deadline = deadline or Deadline(get_settings().advisor_budget_ms / 1000)
        log.info(
            "event_received",
            extra={
                "event_id": event.id,
                "channel": event.channel.value,
                "guest": stay.guest.redacted(),
            },
        )
        if looks_like_emergency(event.text):
            return self._emergency_plan(event, stay)

        profile = self._remember_guest(stay.guest)
        if is_thanks(event.text):
            return self._thanks_plan(event, stay)

        result, source = self._classify(event, stay, profile, deadline)
        if any(a.priority == Priority.EMERGENCY for a in result.actions):
            # The model saw danger the patterns missed, such as another language.
            return self._emergency_plan(event, stay, result.actions, source="model")

        repeats = self._repeat_count(stay.guest.guest_id, result.intent)
        actions, deferred = self._apply_policy(result, event, stay, repeats)
        plan = Plan(
            intent=result.intent,
            sentiment=result.sentiment,
            priority=_top_priority(actions).value,
            confidence=result.confidence,
            needs_human_triage=not result.understood
            or (result.confidence is not None and result.confidence < _TRIAGE_BELOW),
            source=source,
            trace_id=event.trace_id or get_trace_id() or None,
        )
        self._fill(plan, actions, event, stay)
        plan.guest_reply = self._choose_reply(result, actions, deferred, event, stay, deadline)
        self._record_request(plan, event, stay)
        log.info(
            "plan_built",
            extra={
                "event_id": event.id,
                "intent": plan.intent,
                "priority": plan.priority,
                "source": plan.source,
                "departments": [a.department.value for a in actions],
            },
        )
        return plan

    def build_emergency_plan(self, event: HotelEvent, stay: StayContext) -> Plan:
        """Plan for a panic button or sensor. Uses no model, whatever the text says."""
        return self._emergency_plan(event, stay)

    # --- emergencies ----------------------------------------------------------

    def _emergency_plan(
        self,
        event: HotelEvent,
        stay: StayContext,
        found: list[DepartmentAction] | None = None,
        source: Literal["model", "rules"] = "rules",
    ) -> Plan:
        details = one_line(event.text, 500)
        self_harm = looks_like_self_harm(event.text)
        summary = "Guest may be at risk: go now" if self_harm else "Emergency: go now"

        actions = [
            DepartmentAction(department=d, summary=summary, details=details)
            for d in (Department.SECURITY, Department.FRONT_DESK)
        ]
        for action in found or []:
            if action.department == Department.REVENUE:
                continue
            if all(a.department != action.department for a in actions):
                actions.append(action)
        needs = stay.guest.accessibility
        if needs.registered_disability or needs.requires_evacuation_assistance:
            actions = [a for a in actions if a.department != Department.ACCESSIBILITY]
            actions.append(
                DepartmentAction(
                    department=Department.ACCESSIBILITY,
                    summary="Guest needs assistance in an emergency",
                    details=_access_details(stay),
                )
            )
        actions = [a.model_copy(update={"priority": Priority.EMERGENCY}) for a in actions]

        plan = Plan(
            intent="emergency",
            sentiment="distressed",
            priority=Priority.EMERGENCY.value,
            emergency=True,
            source=source,
            trace_id=event.trace_id or get_trace_id() or None,
        )
        self._fill(plan, actions, event, stay)
        plan.guest_reply = reply(
            "self_harm" if self_harm else "emergency", stay.guest.language, stay.room_number
        )
        self._remember_guest(stay.guest)
        self._record_request(plan, event, stay)
        log.warning("emergency_plan", extra={"event_id": event.id, "source": plan.source})
        return plan

    # --- classification -------------------------------------------------------

    def _classify(
        self,
        event: HotelEvent,
        stay: StayContext,
        profile: GuestProfile | None,
        deadline: Deadline,
    ) -> tuple[Classification, Literal["model", "rules"]]:
        llm = self.llm
        if llm is None:
            return classify_by_rules(event.text), "rules"
        user = (
            f"Guest context:\n{_context_block(stay, profile)}\n\n"
            f"Current event (channel={event.channel.value}), as a JSON string:\n"
            f"{untrusted(event.text)}"
        )
        try:
            raw = call_within(
                deadline, lambda: llm.classify_json(system=CLASSIFY_SYSTEM, user=user)
            )
            clean = normalize_classify_result(raw)
            return (
                Classification(
                    actions=[DepartmentAction.model_validate(a) for a in clean["actions"]],
                    intent=clean["intent"],
                    sentiment=clean["sentiment"],
                    confidence=clean["confidence"],
                ),
                "model",
            )
        except Exception as error:
            log.warning(
                "classify_fell_back_to_rules",
                extra={"event_id": event.id, "error_type": type(error).__name__},
            )
            return classify_by_rules(event.text), "rules"

    # --- policy ---------------------------------------------------------------

    def _apply_policy(
        self, result: Classification, event: HotelEvent, stay: StayContext, repeats: int
    ) -> tuple[list[DepartmentAction], bool]:
        """Set priorities and add departments. Returns (actions, any work deferred)."""
        settings = get_settings()
        is_repeat = repeats >= settings.repeat_issue_threshold
        quiet = in_quiet_hours(self.clock(), stay)
        abusive = looks_abusive(event.text)
        deferred = False

        actions: list[DepartmentAction] = []
        for action in result.actions:
            priority, notes = action.priority, [action.details]
            if is_repeat:
                priority = _bump(priority)
                notes.append(
                    f"Reported {repeats + 1} times in {settings.repeat_issue_window_hours} hours."
                )
            elif stay.guest.vip and priority == Priority.NORMAL:
                priority = Priority.HIGH
            if (
                quiet
                and action.department in _QUIET_DEFERRABLE
                and _rank(priority) <= _rank(Priority.NORMAL)
            ):
                priority = Priority.LOW
                deferred = True
                notes.append("Quiet hours: leave until morning unless the guest asks again.")
            if action.department == Department.REVENUE:
                priority = min(priority, Priority.NORMAL, key=_rank)
            if action.department in (Department.SECURITY, Department.ACCESSIBILITY):
                priority = max(priority, Priority.HIGH, key=_rank)
            actions.append(
                action.model_copy(
                    update={"priority": priority, "details": " ".join(n for n in notes if n)}
                )
            )

        top = _top_priority(actions)

        def add(department: Department, summary: str, details: str, priority: Priority) -> None:
            if all(a.department != department for a in actions):
                actions.append(
                    DepartmentAction(
                        department=department, summary=summary, details=details, priority=priority
                    )
                )

        if abusive:
            add(
                Department.SECURITY,
                "Review an abusive message",
                one_line(event.text, 500),
                Priority.HIGH,
            )
        if is_repeat:
            add(
                Department.GUEST_RELATIONS,
                "Follow up on a repeated problem",
                f"Same kind of request {repeats + 1} times in "
                f"{settings.repeat_issue_window_hours} hours.",
                Priority.HIGH,
            )
        elif abusive or result.sentiment in ("frustrated", "distressed"):
            add(
                Department.GUEST_RELATIONS,
                "Follow up with an unhappy guest",
                "The message reads as unhappy.",
                top,
            )
        text = event.text.lower().replace("\u2019", "'")
        if (
            stay.guest.accessibility.registered_disability
            and _rank(top) >= _rank(Priority.HIGH)
            and any(word in text for word in _ACCESS_WORDS)
        ):
            add(
                Department.ACCESSIBILITY,
                "Check the guest can get around",
                _access_details(stay),
                top,
            )
        return actions, deferred

    def _choose_reply(
        self,
        result: Classification,
        actions: list[DepartmentAction],
        deferred: bool,
        event: HotelEvent,
        stay: StayContext,
        deadline: Deadline,
    ) -> GuestReply | None:
        requested = [a for a in result.actions if DEPARTMENTS[a.department].reply]
        if looks_abusive(event.text):
            key = "abuse"
        elif any(a.department == Department.GUEST_RELATIONS for a in actions):
            key = "recovery"
        elif not requested:
            return None
        elif deferred and len(actions) == 1:
            key = "deferred"
        elif len(requested) > 1:
            key = "team"
        else:
            key = DEPARTMENTS[requested[0].department].reply or "team"
        return reply(key, stay.guest.language, stay.room_number, self.llm, deadline)

    # --- shared ---------------------------------------------------------------

    def _fill(
        self, plan: Plan, actions: list[DepartmentAction], event: HotelEvent, stay: StayContext
    ) -> None:
        plan.events = [
            AgentEvent(
                agent="Orchestrator",
                type=AgentEventType.THOUGHT,
                message=f'Received by {event.channel.value}: "{one_line(event.text, 140)}"',
                room=stay.room_number,
            ),
            AgentEvent(
                agent="Orchestrator",
                type=AgentEventType.DECISION,
                message="Routing to: " + ", ".join(a.department.value for a in actions),
                details=f"intent={plan.intent} sentiment={plan.sentiment} source={plan.source}",
                room=stay.room_number,
            ),
        ]
        for action in actions:
            events, call = plan_action(action, stay)
            plan.events.extend(events)
            plan.tool_calls.append(call)

    def _thanks_plan(self, event: HotelEvent, stay: StayContext) -> Plan:
        return Plan(
            intent="thanks",
            sentiment="positive",
            priority=Priority.LOW.value,
            events=[
                AgentEvent(
                    agent="Orchestrator",
                    type=AgentEventType.THOUGHT,
                    message="The guest said thank you. Nothing to do.",
                    room=stay.room_number,
                )
            ],
            guest_reply=reply("thanks", stay.guest.language),
            trace_id=event.trace_id or get_trace_id() or None,
        )

    # Memory is a convenience. If it fails, the guest still gets an answer.

    def _remember_guest(self, guest: GuestProfile) -> GuestProfile | None:
        try:
            return self.memory.upsert_from_reservation(guest)
        except Exception as error:
            log.error("memory_write_failed", extra={"error_type": type(error).__name__})
            return None

    def _repeat_count(self, guest_id: str, intent: str) -> int:
        # Three different requests in a day is a normal stay. Three problems is not.
        if not any(word in intent.lower() for word in _PROBLEM_INTENTS):
            return 0
        window = timedelta(hours=get_settings().repeat_issue_window_hours)
        try:
            return self.memory.count_recent_intents(guest_id, intent, within=window)
        except Exception as error:
            log.error("memory_read_failed", extra={"error_type": type(error).__name__})
            return 0

    def _record_request(self, plan: Plan, event: HotelEvent, stay: StayContext) -> None:
        summary = one_line(event.text, 120)
        try:
            self.memory.record_request(stay.guest.guest_id, summary, intent=plan.intent)
        except Exception as error:
            log.error("memory_write_failed", extra={"error_type": type(error).__name__})
            return
        plan.memory_updates.append(
            MemoryUpdate(
                op="record_request",
                guest_id=stay.guest.guest_id,
                summary=f"{plan.intent}: {summary}",
            )
        )


def _context_block(stay: StayContext, profile: GuestProfile | None) -> str:
    """What the model may know. Names, contact details, room numbers and
    accessibility needs are left out: classification does not need them."""
    lines = [
        f"VIP: {'yes' if stay.guest.vip else 'no'}",
        f"Preferred language: {untrusted(one_line(stay.guest.language, 20))}",
    ]
    history = profile.past_requests if profile else []
    lines.append(f"Returning guest: {'yes' if history or stay.is_returning_guest else 'no'}")
    if profile and profile.preferences:
        known = {one_line(k, 40): one_line(v, 80) for k, v in list(profile.preferences.items())[:8]}
        lines.append(f"Known preferences: {untrusted(known)}")
    if history:
        recent = [one_line(decode_request(line)[2], 160) for line in history[-5:]]
        lines.append(f"Recent requests, oldest first: {untrusted(recent)}")
    return "\n".join(lines)


def _access_details(stay: StayContext) -> str:
    needs = stay.guest.accessibility
    parts = ["Guest has registered accessibility needs."]
    if needs.mobility_aid != MobilityAid.NONE:
        parts.append(f"Mobility aid: {needs.mobility_aid.value.replace('_', ' ')}.")
    if needs.hearing_impairment:
        parts.append("May not hear alarms or knocking.")
    if needs.visual_impairment:
        parts.append("May need guiding.")
    if needs.requires_evacuation_assistance:
        parts.append("Needs help to evacuate.")
    return " ".join(parts)


def _rank(priority: Priority) -> int:
    return _PRIORITY_ORDER.index(priority)


def _top_priority(actions: list[DepartmentAction]) -> Priority:
    return max((a.priority for a in actions), key=_rank, default=Priority.NORMAL)


def _bump(priority: Priority) -> Priority:
    """One step up, stopping below emergency."""
    return _PRIORITY_ORDER[min(_rank(priority) + 1, _rank(Priority.URGENT))]
