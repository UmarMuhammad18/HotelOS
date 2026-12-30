"""Text helpers: normalising, abuse detection and fencing untrusted input."""

from __future__ import annotations

import json
import re
import unicodedata

_ACCENTS = re.compile("[\u0300-\u036f]")
_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]")


def normalise(text: str) -> str:
    """Straighten apostrophes and drop accents and invisible characters."""
    text = _CONTROL.sub("", text or "").replace("\u2019", "'").replace("\u2018", "'")
    return unicodedata.normalize("NFC", _ACCENTS.sub("", unicodedata.normalize("NFD", text)))


def one_line(text: object, limit: int) -> str:
    """Collapse whitespace and trim, for titles and single-line fields."""
    return " ".join(_CONTROL.sub(" ", str(text or "")).split())[:limit]


def untrusted(value: object) -> str:
    """Encode guest-supplied data for a prompt.

    JSON escapes quotes and newlines, so the text cannot close its own field
    and pose as instructions. "<" is escaped so it cannot forge a tag.
    """
    return json.dumps(value, ensure_ascii=False, default=str).replace("<", "\\u003c")


_ABUSE = re.compile(
    r"\bf[\W_]*u[\W_]*c[\W_]*k(?:ing|er|ed|s)?\W+(?:you|off|idiots?|morons?)\b"
    r"|\bkill\s+you(?:rself)?\b"
    r"|\bi(?:\s+will|'ll|\s+am\s+going\s+to|'m\s+going\s+to)\s+(?:hurt|kill|hit|stab|punch)\b"
    r"|\bpiece\s+of\s+(?:shit|trash)\b"
    r"|\bshut\s+up\b"
    r"|\byou(?:'re)?(?:\s+\w+){0,3}\s+(?:idiots?|morons?|stupid|assholes?|bastards?|bitch(?:es)?)\b",
    re.I,
)


def looks_abusive(text: str) -> bool:
    """Threats and insults aimed at staff. Swearing about a problem is not abuse."""
    return bool(_ABUSE.search(normalise(text)))
