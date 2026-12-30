"""Clean up the model's classification before anything acts on it.

Maps department aliases, clamps values to the allowed sets, trims text and
drops actions that make no sense. Pure functions, no I/O.
"""

from __future__ import annotations

from typing import Any

from app.models import Department, Priority
from app.safety.text import one_line

_DEPARTMENTS = {d.value for d in Department}
_PRIORITIES = {p.value for p in Priority}
_MAX_ACTIONS = 4

# Common LLM aliases → canonical code.
_DEPT_ALIASES: dict[str, str] = {
    "front desk": "front_desk",
    "frontdesk": "front_desk",
    "reception": "front_desk",
    "hk": "housekeeping",
    "house keeping": "housekeeping",
    "f&b": "food_beverage",
    "fnb": "food_beverage",
    "food and beverage": "food_beverage",
    "food & beverage": "food_beverage",
    "room service": "food_beverage",
    "guest experience": "guest_relations",
    "guest relations": "guest_relations",
    "gr": "guest_relations",
    "eng": "maintenance",
    "engineering": "maintenance",
    "security team": "security",
    "res": "reservations",
    "reservations team": "reservations",
}

_SENTIMENTS = {"neutral", "positive", "frustrated", "distressed"}


def _norm_dept(raw: Any) -> str | None:
    if raw is None:
        return None
    s = str(raw).strip().lower().replace("-", "_")
    if s in _DEPARTMENTS:
        return s
    # try spaces version for alias lookup
    spaced = s.replace("_", " ")
    if spaced in _DEPT_ALIASES:
        return _DEPT_ALIASES[spaced]
    if s in _DEPT_ALIASES:
        return _DEPT_ALIASES[s]
    return None


def _norm_priority(raw: Any) -> str:
    if raw is None:
        return "normal"
    s = str(raw).strip().lower()
    if s in _PRIORITIES:
        return s
    return "normal"


def _norm_sentiment(raw: Any) -> str:
    if raw is None:
        return "neutral"
    s = str(raw).strip().lower()
    if s in _SENTIMENTS:
        return s
    # soft mapping
    if s in ("angry", "upset", "annoyed"):
        return "frustrated"
    if s in ("scared", "panic", "afraid", "worried"):
        return "distressed"
    if s in ("happy", "grateful", "thankful"):
        return "positive"
    return "neutral"


def _norm_confidence(raw: Any) -> float | None:
    if raw is None:
        return None
    try:
        c = float(raw)
    except (TypeError, ValueError):
        return None
    if c != c:  # NaN
        return None
    return max(0.0, min(1.0, c))


def _norm_action(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    dept = _norm_dept(raw.get("department"))
    if not dept:
        return None

    summary = one_line(raw.get("summary"), 120) or "Guest request"
    details = one_line(raw.get("details"), 500)
    priority = _norm_priority(raw.get("priority"))

    coord_raw = raw.get("requires_coordination_with") or []
    if not isinstance(coord_raw, list):
        coord_raw = []
    coordination: list[str] = []
    for item in coord_raw:
        d = _norm_dept(item)
        if d and d not in coordination and d != dept:
            coordination.append(d)

    return {
        "department": dept,
        "summary": summary,
        "details": details,
        "priority": priority,
        "requires_coordination_with": coordination,
    }


def normalize_classify_result(raw: Any) -> dict[str, Any]:
    """Return a clean classify dict, or raise ValueError if unusable.

    Raises
    ------
    ValueError
        If `raw` is not a dict or yields zero valid actions after
        normalisation. The orchestrator then falls back to rules.
    """
    if not isinstance(raw, dict):
        raise ValueError(f"classify result is not a dict: {type(raw).__name__}")

    actions_in = raw.get("actions") or []
    if not isinstance(actions_in, list):
        raise ValueError("classify 'actions' is not a list")

    actions: list[dict[str, Any]] = []
    for item in actions_in:
        normalised = _norm_action(item)
        if normalised is None or len(actions) == _MAX_ACTIONS:
            continue
        # One task per department. A repeat would dispatch the same people twice.
        if all(a["department"] != normalised["department"] for a in actions):
            actions.append(normalised)

    if not actions:
        raise ValueError("no valid actions after normalisation")

    intent = one_line(raw.get("intent"), 60).replace("|", " ") or "unclassified"
    sentiment = _norm_sentiment(raw.get("sentiment"))
    confidence = _norm_confidence(raw.get("confidence"))

    return {
        "actions": actions,
        "intent": intent,
        "sentiment": sentiment,
        "confidence": confidence,
    }
