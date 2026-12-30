"""Check that generated text only uses numbers it was given."""

from __future__ import annotations

import re

_NUMBER = re.compile(r"\d+")


def invents_numbers(text: str, facts: str) -> bool:
    """True when the text has a room, count or time that is not in the facts."""
    allowed = {n.lstrip("0") or "0" for n in _NUMBER.findall(facts)}
    return any((n.lstrip("0") or "0") not in allowed for n in _NUMBER.findall(text))
