"""Run the YAML fixtures through the real orchestrator.

Every case starts with empty guest memory. Events within a case share it, so a
case can test a repeated complaint.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import yaml

from app.agents.orchestrator import Orchestrator
from app.llm.client import LLMClient
from app.llm.deadline import Deadline
from app.memory.guest_memory import GuestMemory
from app.memory.store import InMemoryStore
from app.models import EventChannel, GuestProfile, HotelEvent, StayContext
from evals.scoring import CaseResult, check

FIXTURES = Path(__file__).parent / "fixtures"


def load_cases(path: Path) -> list[dict[str, Any]]:
    cases: list[dict[str, Any]] = yaml.safe_load(path.read_text(encoding="utf-8"))["cases"]
    return cases


def run_case(
    fixture: str, case: dict[str, Any], llm: LLMClient | None, budget_seconds: float = 15.0
) -> CaseResult:
    result = CaseResult(fixture, case["id"], case.get("description", ""))
    guest = GuestProfile(
        guest_id="eval-guest",
        full_name="Eval Guest",
        language=case.get("language", "en"),
        vip=case.get("vip", False),
    )
    stay = StayContext(
        guest=guest,
        room_number="412",
        check_in=date(2026, 1, 5),
        check_out=date(2026, 1, 8),
        reservation_id="eval-stay",
    )
    orchestrator = Orchestrator(llm=llm, memory=GuestMemory(InMemoryStore()))
    try:
        for step in case["events"]:
            event = HotelEvent(
                channel=EventChannel.GUEST_CHAT,
                reservation_id=stay.reservation_id,
                room_number=stay.room_number,
                guest_id=guest.guest_id,
                text=step["text"],
                received_at=datetime.now(UTC),
            )
            plan = orchestrator.build_plan(event, stay, Deadline(budget_seconds))
            if (
                llm is not None
                and plan.source == "rules"
                and not plan.emergency
                and plan.tool_calls
            ):
                result.error = "the model did not answer, so rules did"
            result.checks += check(step.get("expect", {}), plan)
    except Exception as error:
        result.error = f"{type(error).__name__}: {error}"
    return result


def run_fixture(path: Path, llm: LLMClient | None) -> list[CaseResult]:
    """Without a model, skip the cases marked `needs_model: true`."""
    return [
        run_case(path.stem, case, llm)
        for case in load_cases(path)
        if llm is not None or not case.get("needs_model", False)
    ]
