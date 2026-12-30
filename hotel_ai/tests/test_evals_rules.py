"""The eval fixtures must pass on the keyword rules alone."""

import pytest

from evals.runner import FIXTURES, load_cases, run_case

_CASES = [
    pytest.param(path.stem, case, id=f"{path.stem}-{case['id']}")
    for path in sorted(FIXTURES.glob("*.yaml"))
    for case in load_cases(path)
    if not case.get("needs_model", False)
]


@pytest.mark.parametrize(("fixture", "case"), _CASES)
def test_fixture(fixture, case):
    result = run_case(fixture, case, llm=None)
    assert result.error is None
    assert result.passed, [f"{c.name} ({c.detail})" for c in result.checks if not c.passed]
