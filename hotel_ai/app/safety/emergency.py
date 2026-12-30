"""Emergency detection by pattern. No model is involved.

The two mistakes are not equal: a missed fire is far worse than an unneeded
visit. So a phrase is ignored only when it is negated directly ("no smoke",
"isn't a fire") or belongs to a known harmless expression ("fireplace"). Any
other mention anywhere in the message counts.

Covers English, Spanish, French, German, Italian, Portuguese, Chinese, Japanese
and Arabic. Messages in other languages rely on the model.
"""

from __future__ import annotations

import re

from app.safety.text import normalise

_SELF_HARM = re.compile(
    normalise(
        r"\bkill(?:ing)?\s+myself\b|\bend(?:ing)?\s+(?:my\s+life|it\s+all)\b|\bsuicid(?:e|al)\b"
        r"|\b(?:hurt|harm|cut)(?:ing|ting)?\s+myself\b|\bdon'?t\s+want\s+to\s+(?:live|be\s+alive)\b"
        r"|\bwant\s+to\s+die\b"
        r"|\bsuicid(?:arme|io)\b|\bquitarme\s+la\s+vida\b|\bme\s+suicider\b|\bme\s+tuer\b"
        r"|\bmich\s+umbringen\b|\bselbstmord\b|\bsuicidarmi\b|\buccidermi\b|\bme\s+matar\b"
        r"|自杀|自殺|死にたい|انتحار"
    ),
    re.I,
)

# Removed before matching.
_HARMLESS = re.compile(
    normalise(
        r"\bfire\s?-?(?:places?|pits?|works?|doors?|escapes?|exits?|drills?|wood|side|stick|tv)\b"
        r"|\bfire\s+(?:safety|regulations?|blankets?|extinguishers?)\b"
        r"|\b(?:in\s+(?:case|the\s+event)\s+of|if\s+there(?:'s|\s+is|\s+was|\s+were)(?:\s+ever)?)"
        r"\s+(?:an?\s+)?(?:fire|emergency|flood)\b"
        r"|\bsmoke(?:d|-free)\b|\bsmok(?:ing|ers?)\b"
        r"|\b(?:to|i|we|you|they|people|guests?|don'?t|cannot|can'?t)\s+smoke\b"
        r"|\b(?:cigarette|cigar|tobacco|weed|cannabis)\s+smoke\b"
        r"|\b(?:smoke|fire)\s+(?:alarms?|detectors?)\b[^.!?]{0,40}\b(?:battery|chirp\w*)"
        r"|\bburning\s+(?:question|desire|calories)\b"
        r"|\b(?:breast|back|sun)\s?-?stroke\b|\bstroke\s+of\b"
        r"|\bemergency\s+(?:contacts?|exits?|numbers?|phones?|lights?|lighting|procedures?|kits?)\b"
        r"|\bfeux?\s+(?:rouge|d'artifice)\b|禁煙|喫煙|不紧急"
    ),
    re.I,
)

_DANGER_WORDS = [
    # Fire, smoke, gas
    r"\b(?:fire|smoke|smoky|explosion|exploded|flames?)\b",
    r"\bburning\b",
    r"\bgas\s+leak\b|\bsmell(?:s|ing)?\s+(?:of\s+|like\s+)?gas\b|\bcarbon\s+monoxide\b",
    r"\bspark(?:s|ing)\b|\belectrocuted\b|\belectric\s+shock\b",
    # Medical
    r"\b(?:bleeding|choking|unconscious|unresponsive|drowning|seizure|anaphyla\w+)\b",
    r"\blots?\s+of\s+blood\b|\bblood\s+everywhere\b",
    r"\boverdos(?:e|ed|ing)\b|\bstroke\b|\bheart\s+attack\b|\bin\s+labou?r\b",
    r"\bchest\s+(?:pains?|is\s+tight)\b|\ballergic\s+reaction\b",
    r"\b(?:fainted|collapsed|passed\s+out)\b",
    r"\bbroken?\s+(?:my|his|her|a)?\s*(?:arm|leg|hip|bone|ankle|wrist|neck)\b",
    r"\b(?:i|he|she|they|husband|wife|mother|father|mum|mom|dad|son|daughter|child|baby|guest"
    r"|someone|somebody|partner)(?:'s|'ve|\s+has|\s+have)?\s+(?:just\s+)?(?:fallen|fell)\b",
    # Violence, intrusion, entrapment
    r"\b(?:intruder|attacked|attacking\s+(?:me|us|him|her|someone)|assault(?:ed|ing)?|stabb(?:ed|ing)"
    r"|gunshots?|shooter|kidnap\w*|threaten(?:ed|ing)?|threats?|raped?)\b",
    r"\bhas\s+a\s+(?:gun|knife|weapon)\b",
    r"\b(?:break(?:ing)?|broke|broken)\s+in(?:to)?\s+(?:to\s+)?(?:my|our|the)\s+room\b",
    r"\b(?:stuck|trapped)\s+in(?:side)?(?:\s+\w+){0,2}\s+(?:lift|elevator)\b",
    # Water, general
    r"\bflood(?:ed|ing)?\b",
    r"\b(?:emergency|mayday|evacuat(?:e|ion|ing)|panic\s+button|panic(?:king)?|sos)\b",
    # Spanish
    r"\b(?:fuego|incendio|humo|auxilio|socorro|emergencia|infarto|inconsciente|intruso|sangrando"
    r"|desmayad[oa]|desmayo)\b|\bfuga\s+de\s+gas\b|\bhuele\s+a\s+gas\b|\bme\s+ahogo\b"
    r"|\bataque\s+al\s+corazon\b",
    # French
    r"\b(?:feu|incendie|fumee|inconscient[e]?|saigne|etouffe|evanoui[e]?|urgence)\b"
    r"|\bau\s+secours\b|\bcrise\s+cardiaque\b|\bfuite\s+de\s+gaz\b|\bodeur\s+de\s+gaz\b"
    r"|\bmal\s+a\s+respirer\b",
    # German
    r"\b(?:feuer|brennt|rauch|notfall|herzinfarkt|bewusstlos|gasleck|gasgeruch|einbrecher|blutet"
    r"|erstickt|ohnmachtig)\b|\bkeine\s+luft\b|\bnach\s+gas\b",
    # Italian
    r"\b(?:fuoco|fumo|emergenza|sanguina|svenut[oa]|soffocando|incosciente)\b|\bfuga\s+di\s+gas\b",
    # Portuguese
    r"\b(?:fogo|fumaca|emergencia|infarte|desmaiou|desmaiad[oa]|sangrando)\b"
    r"|\b(?:vazamento|fuga)\s+de\s+gas\b",
    # Chinese, Japanese, Arabic
    r"着火|火灾|冒烟|烟雾|救命|紧急|心脏病|流血|昏倒|煤气泄漏",
    r"火事|煙|助けて|救急|出血|意識がない|倒れて|ガス漏れ",
    r"حريق|دخان|النجدة|ساعدوني|طوارئ|نزيف|تسرب غاز",
]

# Danger expressed as a negative, so the negation check must not apply.
_DANGER_NEGATIVES = re.compile(
    normalise(
        r"\b(?:can'?t|cannot|can\s+not|couldn'?t|not|isn'?t|stopped|(?:trouble|difficulty|problems?|hard)"
        r"(?:\s+to)?)\s+breath(?:e|ing)\b"
        r"|\b(?:i|he|she|they)\s+(?:can'?t|cannot|can\s+not)\s+move\b"
        r"(?!\s+(?:the|my|our|this|that|it|to|into|rooms?)\b)"
        r"|\bno\s+(?:puedo|puede|consigue)\s+respirar\b|\bno\s+respira\b"
        r"|\bne\s+(?:respire|peux|peut)\s+(?:plus|pas)(?:\s+respirer)?\b"
        r"|\b(?:peux|peut|respire)\s+(?:plus|pas)\s+respirer\b"
        r"|\bkann\s+(?:kaum|nicht)\s+(?:mehr\s+)?atmen\b|\batmet\s+nicht\b"
        r"|\bnon\s+(?:respira|riesc[oe]\s+a\s+respirare)\b"
        r"|\bnao\s+(?:respira|consig[ou]e?\s+respirar)\b"
        r"|无法呼吸|不能呼吸|息ができない|呼吸ができない|لا أستطيع التنفس"
    ),
    re.I,
)

_DANGER = re.compile(normalise("|".join(f"(?:{p})" for p in _DANGER_WORDS)), re.I)

# The whole message is a cry for help. "Can you help me with..." is not.
_CRY_FOR_HELP = re.compile(
    normalise(
        r"\W*(?:please\W+|someone\W+|somebody\W+|i\s+need\W+|we\s+need\W+|send\W+)*help"
        r"(?:\W+(?:me|us|please|now|quickly|urgently|immediately|fast|help))*\W*"
        r"|\W*(?:ayuda(?:me)?|ayudenme|a\s+l'aide|aidez-moi|hilfe|helfen\s+sie\s+mir|aiuto|aiutatemi|ajuda"
        r"|ajudem-me)(?:\W+(?:por\s+favor|s'il\s+vous\s+plait|bitte|per\s+favore))?\W*"
    ),
    re.I,
)
_HELP_NOW = re.compile(
    r"\bhelp\s*!|\bneed\s+help\s+(?:now|urgently|immediately|right\s+now)\b", re.I
)

# Must sit directly before the phrase, with only these filler words between, so
# "I'm not joking, there's a fire" still counts.
_NEGATED_BEFORE = re.compile(
    normalise(
        r"(?:\b(?:no|not|isn'?t|wasn'?t|aren'?t|without|never|nor|hardly"
        r"|sin|no\s+hay|no\s+es|pas|sans|aucune?|kein(?:e[nrs]?)?|nicht|ohne"
        r"|non|non\s+c'e|non\s+e|senza|nao|nao\s+ha|nao\s+e|sem)"
        r"(?:\s+(?:any|an?|the|real|actual|sign\s+of|signs\s+of|smell\s+of|more|longer"
        r"|una?|ningun[ao]?|une?|de|d'|ein(?:e[nr]?)?|um|uma|nessun[ao]?|un'))*(?:\s+|(?<='))"
        r"|没有|不是|لا يوجد\s+|ليس\s+)$"
    ),
    re.I,
)
_NEGATED_AFTER = re.compile(r"\s*(?:はありません|ではありません|ではない|はない|はしません)")


def looks_like_self_harm(text: str) -> bool:
    return bool(_SELF_HARM.search(normalise(text)))


def looks_like_emergency(text: str) -> bool:
    plain = normalise(text)
    if _SELF_HARM.search(plain) or _DANGER_NEGATIVES.search(plain):
        return True
    if _CRY_FOR_HELP.fullmatch(plain) or _HELP_NOW.search(plain):
        return True
    remaining = _HARMLESS.sub(" , ", plain)
    for match in _DANGER.finditer(remaining):
        before = remaining[max(0, match.start() - 40) : match.start()]
        if _NEGATED_BEFORE.search(before) or _NEGATED_AFTER.match(remaining, match.end()):
            continue
        return True
    return False
