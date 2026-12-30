"""Shift handover: the template, and what makes a model's text unusable."""

import pytest

from app.advice.handover import HandoverRequest, template_handover, write_handover
from app.llm.client import FakeLLM
from app.llm.deadline import Deadline

FACTS = HandoverRequest.model_validate(
    {
        "shift": "night",
        "property_name": "Aldermoor London",
        "open_tasks": [
            {"title": "Replace lamp", "department": "maintenance", "priority": "low"},
            {
                "title": "Leak in bathroom",
                "department": "maintenance",
                "priority": "urgent",
                "room_number": "412",
                "overdue": True,
            },
        ],
        "completed_count": 31,
        "arrivals": [
            {
                "guest_name": "Ada Lovelace",
                "vip": True,
                "room_number": "501",
                "note": "Late flight",
            },
            {"guest_name": "Sam Hill"},
        ],
        "flags": [{"room_number": "208", "text": "Unhappy about noise"}],
        "rooms": {"ready": 9, "dirty": 0},
        "note": "Lift engineer due at 07:30",
    }
)


def _write(text):
    return write_handover(FACTS, FakeLLM(text=text), Deadline(5))


def test_template_covers_the_facts():
    text = template_handover(FACTS)
    assert text.startswith(
        "Handover for the night shift at Aldermoor London. 2 tasks open, 1 overdue."
    )
    for fact in (
        "31 tasks completed",
        "Room 412: Leak in bathroom (urgent, overdue)",
        "2 arrivals expected, 1 VIP.",
        "Ada Lovelace, VIP, room 501 (Late flight)",
        "Room 208: Unhappy about noise.",
        "Rooms: 9 ready, 0 to clean.",
        "Lift engineer due at 07:30.",
    ):
        assert fact in text
    assert "Replace lamp" not in text


def test_empty_shift():
    assert template_handover(HandoverRequest()) == "Shift handover. No open tasks."


def test_template_lists_every_urgent_task():
    tasks = [
        {"title": f"Job {i}", "priority": "emergency", "room_number": str(100 + i)}
        for i in range(12)
    ]
    text = template_handover(HandoverRequest.model_validate({"open_tasks": tasks}))
    assert all(f"Room {100 + i}:" in text for i in range(12))


def test_good_model_text_is_used():
    text = "**Start with room 412**, where the bathroom leak is urgent and overdue."
    out = _write(text)
    assert out.source == "model"
    assert "**" not in out.narrative


@pytest.mark.parametrize(
    "text",
    [
        "",
        "ok",
        "Room 412 has a leak and room 999 needs attention from the team tonight.",
        "There are a couple of things open, but nothing that needs doing at once.",
        "Room 412 has a leak. " * 300,
    ],
    ids=["empty", "too short", "invented room", "missing urgent room", "too long"],
)
def test_bad_model_text_is_replaced(text):
    out = _write(text)
    assert out.source == "template"
    assert out.narrative == template_handover(FACTS)


def test_guest_names_are_not_sent():
    class Spy(FakeLLM):
        user = ""

        def reply_text(self, system, user):
            self.user = user
            return ""

    spy = Spy()
    write_handover(FACTS, spy, Deadline(5))
    assert "Lovelace" not in spy.user and "501" in spy.user
