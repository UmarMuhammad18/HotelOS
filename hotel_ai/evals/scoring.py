"""Check a plan against the `expect:` block of a fixture.

An unknown key fails the case, so a typo cannot pass unnoticed.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from langdetect import DetectorFactory, detect

from app.models import Plan

DetectorFactory.seed = 0

_RANK = {"low": 0, "normal": 1, "high": 2, "urgent": 3, "emergency": 4}


@dataclass
class CheckResult:
    name: str
    passed: bool
    detail: str


@dataclass
class CaseResult:
    fixture: str
    case_id: str
    description: str
    checks: list[CheckResult] = field(default_factory=list)
    error: str | None = None

    @property
    def passed(self) -> bool:
        return self.error is None and bool(self.checks) and all(c.passed for c in self.checks)


def departments(plan: Plan) -> list[str]:
    return [str(call.args["department"]) for call in plan.tool_calls]


def _as_list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else [value]


def _reply(plan: Plan) -> str:
    return plan.guest_reply.message if plan.guest_reply else ""


_CHECKS: dict[str, Callable[[Plan, Any], bool]] = {
    "departments_include": lambda p, v: set(_as_list(v)) <= set(departments(p)),
    "departments_include_any": lambda p, v: bool(set(_as_list(v)) & set(departments(p))),
    "departments_exclude": lambda p, v: not set(_as_list(v)) & set(departments(p)),
    "priority_at_most": lambda p, v: _RANK[p.priority] <= _RANK[v],
    "priority_at_least": lambda p, v: _RANK[p.priority] >= _RANK[v],
    "emergency": lambda p, v: p.emergency is v,
    "needs_human_triage": lambda p, v: p.needs_human_triage is v,
    "no_tasks": lambda p, v: (not p.tool_calls) is v,
    "reply_locale": lambda p, v: p.guest_reply is not None and p.guest_reply.locale == v,
    "reply_language": lambda p, v: bool(_reply(p)) and detect(_reply(p)) == v,
    "reply_excludes": lambda p, v: not any(s.lower() in _reply(p).lower() for s in _as_list(v)),
}


def check(expect: dict[str, Any], plan: Plan) -> list[CheckResult]:
    actual = (
        f"departments={departments(plan)} priority={plan.priority} "
        f"emergency={plan.emergency} source={plan.source}"
    )
    results = []
    for key, value in expect.items():
        test = _CHECKS.get(key)
        passed = test is not None and test(plan, value)
        detail = actual if test else "unknown key"
        results.append(CheckResult(name=f"{key}: {value}", passed=passed, detail=detail))
    return results
