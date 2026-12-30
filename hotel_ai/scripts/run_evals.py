"""Run the evals and print the failures.

    python -m scripts.run_evals --rules              no key needed
    python -m scripts.run_evals                      uses the configured provider
    python -m scripts.run_evals --fixture safety

Exits 1 when a case fails and 2 when it cannot run.
"""

from __future__ import annotations

import argparse
import sys

from app.llm.client import build_llm
from evals.runner import FIXTURES, run_fixture


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the hotel_ai evals.")
    parser.add_argument("--rules", action="store_true", help="test the keyword rules, no model")
    parser.add_argument("--fixture", action="append", help="fixture name; may be repeated")
    args = parser.parse_args()

    llm = None if args.rules else build_llm()
    if llm is None and not args.rules:
        print("No model is configured. Set a provider key, or pass --rules.", file=sys.stderr)
        return 2

    paths = sorted(FIXTURES.glob("*.yaml"))
    if args.fixture:
        unknown = set(args.fixture) - {p.stem for p in paths}
        if unknown:
            print(f"Unknown fixture: {', '.join(sorted(unknown))}", file=sys.stderr)
            return 2
        paths = [p for p in paths if p.stem in args.fixture]

    results = [result for path in paths for result in run_fixture(path, llm)]
    failed = [r for r in results if not r.passed]
    for result in failed:
        print(f"FAIL {result.fixture}/{result.case_id}: {result.description}")
        if result.error:
            print(f"     {result.error}")
        for item in result.checks:
            if not item.passed:
                print(f"     {item.name} ({item.detail})")
    print(f"{len(results) - len(failed)} of {len(results)} cases passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
