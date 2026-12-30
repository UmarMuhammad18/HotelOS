"""Suggestions: rules, and refusing model output with no evidence."""

import json

import pytest

from app.advice.predict import PredictRequest, predict
from app.llm.client import FakeLLM
from app.llm.deadline import Deadline


def _request(**fields):
    return PredictRequest.model_validate({"guest_id": "g1", **fields})


HISTORY = [
    {"check_in": "2026-01-02", "requests": ["Extra towels please", "taxi to the station"]},
    {"check_in": "2026-03-02", "requests": ["could we have more towels"]},
    {"check_in": "2025-06-02", "requests": ["late checkout"]},
]


def _rules(**fields):
    return predict(_request(**fields), None, Deadline(5))


def test_nothing_known_means_no_suggestions():
    out = _rules()
    assert out.suggestions == [] and out.source == "rules"


def test_repeated_request_becomes_a_suggestion_with_its_reason():
    [towels] = _rules(history=HISTORY).suggestions
    assert towels.department == "housekeeping"
    assert towels.reason == "Asked for towels on 2 of the last 3 stays."
    assert len(towels.evidence) == 2


def test_preferences_come_first_and_unknown_ones_are_kept():
    out = _rules(
        preferences={"newspaper": "FT", "pillow": "foam", "late_checkout": True, "spa": False},
        history=HISTORY,
    )
    assert [s.title for s in out.suggestions] == [
        "Put the preferred pillows in the room",
        "Offer a late check-out",
        "Put extra towels in the room",
        "Prepare for a preference: newspaper: FT",
    ]
    assert out.suggestions[0].reason == "Recorded preference: pillow: foam."


def test_limit():
    assert len(_rules(preferences={f"thing {i}": "x" for i in range(9)}, limit=3).suggestions) == 3


GOOD = {
    "title": "Put foam pillows in the room",
    "reason": "The guest prefers foam.",
    "department": "housekeeping",
    "evidence": ["p1"],
}


def _model(*suggestions):
    llm = FakeLLM(text=json.dumps({"suggestions": list(suggestions)}))
    return predict(_request(preferences={"pillow": "foam"}), llm, Deadline(5))


def test_grounded_model_suggestion_is_used():
    out = _model(GOOD)
    assert out.source == "model"
    assert out.suggestions[0].evidence == ["Preference: pillow: foam"]


@pytest.mark.parametrize(
    "change",
    [
        {"evidence": []},
        {"evidence": ["p9"]},
        {"evidence": None},
        {"evidence": [["p1"]]},
        {"department": "revenue"},
        {"department": ["housekeeping"]},
        {"title": ""},
        {"reason": "Asked on 7 stays."},
    ],
    ids=str,
)
def test_ungrounded_model_suggestion_is_dropped(change):
    out = _model({**GOOD, **change})
    assert out.source == "rules"
    assert out.suggestions[0].title == "Put the preferred pillows in the room"


@pytest.mark.parametrize("text", ["", "sorry", "[]", '{"suggestions": "x"}'])
def test_junk_falls_back(text):
    out = predict(_request(preferences={"pillow": "foam"}), FakeLLM(text=text), Deadline(5))
    assert out.source == "rules" and out.suggestions
