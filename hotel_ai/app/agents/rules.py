"""Keyword router used when there is no model, or it failed or ran out of time.

Understands the common requests in English, Spanish, French, German, Italian
and Portuguese. Anything else goes to the front desk for a person to read.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from app.models import Department, DepartmentAction, Priority
from app.safety.text import normalise, one_line


@dataclass(frozen=True)
class Classification:
    actions: list[DepartmentAction]
    intent: str
    sentiment: str = "neutral"
    confidence: float | None = None
    understood: bool = True


@dataclass(frozen=True)
class _Rule:
    department: Department
    intent: str
    title: str
    pattern: re.Pattern[str]
    priority: Priority = Priority.NORMAL


def _words(pattern: str) -> re.Pattern[str]:
    return re.compile(rf"\b(?:{normalise(pattern)})\b", re.I)


_BROKEN = (
    r"broken|not\s+working|isn'?t\s+working|doesn'?t\s+work|does\s+not\s+work|stopped\s+working"
    r"|won'?t\s+(?:turn|open|close|shut|work|flush|start|lock)"
    r"|(?:isn'?t|not)\s+(?:cooling|heating|flushing|turning|draining)|no\s+(?:hot\s+)?water|fault\w*|repair|fix"
    r"|no\s+funciona|roto|rota|averiad[oa]|ne\s+(?:fonctionne|marche)\s+pas|en\s+panne|casse"
    r"|funktioniert\s+nicht|geht\s+nicht|kaputt|defekt|non\s+funziona|rott[oa]"
    r"|nao\s+funciona|quebrad[oa]|avariad[oa]"
)

# Checked in order. The first rule to match a department wins for it.
_RULES: list[_Rule] = [
    _Rule(
        Department.MAINTENANCE,
        "maintenance_issue",
        "Leak reported",
        _words(
            r"leak\w*|dripping|drips?|water\s+(?:is\s+)?(?:pouring|coming)|burst\s+pipe|overflow\w*"
            r"|fuga\s+de\s+agua|gotea|gotera|fuite\s+d'eau|fuit|tropft|wasserschaden"
            r"|perde\s+acqua|perdita\s+d'acqua|vazamento|pinga\w*"
        ),
        Priority.HIGH,
    ),
    _Rule(
        Department.MAINTENANCE,
        "maintenance_issue",
        "Heating or cooling fault",
        _words(
            r"a/?c|air\s?-?con(?:ditioning|ditioner)?|heating|heater|radiator|thermostat"
            r"|aire\s+acondicionado|calefaccion|climatisation|clim|chauffage|klimaanlage|heizung"
            r"|aria\s+condizionata|riscaldamento|ar\s+condicionado|aquecimento"
        ),
        Priority.HIGH,
    ),
    _Rule(
        Department.MAINTENANCE,
        "maintenance_issue",
        "Something in the room is not working",
        _words(_BROKEN),
    ),
    _Rule(
        Department.MAINTENANCE,
        "maintenance_issue",
        "Blocked drain or toilet",
        _words(
            r"(?:toilet|sink|shower|drain|bath)\s+(?:is\s+|are\s+)?(?:blocked|clogged)|blocked\s+\w+"
        ),
        Priority.HIGH,
    ),
    _Rule(
        Department.SECURITY,
        "noise_complaint",
        "Noise complaint",
        _words(
            r"nois[ey]\w*|(?:so|very|too|extremely|really)\s+loud|loud\s+(?:music|party|people|guests)"
            r"|shouting|ruido|ruidos[oa]s?|bruit|bruyant\w*|larm|laut|rumore|rumoros[oi]|barulho"
        ),
        Priority.HIGH,
    ),
    _Rule(
        Department.HOUSEKEEPING,
        "amenity_request",
        "Bring towels",
        _words(r"towels?|toallas?|serviettes?|handtuch(?:er)?|asciugaman[oi]|toalhas?"),
    ),
    _Rule(
        Department.HOUSEKEEPING,
        "amenity_request",
        "Bring bedding",
        _words(
            r"pillows?|blankets?|duvets?|sheets|bedding|cots?|cribs?|almohadas?|mantas?"
            r"|oreillers?|couvertures?|kissen|decken?|bettwasche|cuscin[oi]|copert[ae]"
            r"|travesseiros?|almofadas?|cobertor(?:es)?"
        ),
    ),
    _Rule(
        Department.HOUSEKEEPING,
        "amenity_request",
        "Bring room supplies",
        _words(
            r"toiletries|shampoo|soap|toilet\s+(?:paper|rolls?)|toothbrush|slippers|robes?|hangers?"
            r"|iron(?:ing\s+board)?|hair\s?dryer|kettle|jabon|champu|papel\s+higienico|savon"
            r"|papier\s+toilette|seife|toilettenpapier|sapone|carta\s+igienica|sabonete"
        ),
    ),
    _Rule(
        Department.HOUSEKEEPING,
        "housekeeping_request",
        "Clean the room",
        _words(
            r"clean(?:ed|ing)?|housekeeping|dirty|make\s+up\s+(?:my|the|our)\s+room|minibar|limpi\w+"
            r"|nettoy\w+|menage|sauber\w*|reinig\w+|pulir\w*|pulizi[ae]|limpeza|limpar"
        ),
    ),
    _Rule(
        Department.FOOD_BEVERAGE,
        "fnb_request",
        "Food or drink request",
        _words(
            r"room\s+service|breakfast|lunch|sandwich\w*|burger|pizza|coffee|espresso|tea|wine|beer"
            r"|soup|steak|meal|food|hungry|menu|sparkling\s+water|bottles?\s+of\s+water|ice"
            r"|servicio\s+de\s+habitaciones|desayuno|comida|cafe|petit[\s-]dejeuner|repas|manger"
            r"|fruhstuck|essen|kaffee|zimmerservice|colazione|cibo|mangiare|servizio\s+in\s+camera"
            r"|pequeno\s+almoco|servico\s+de\s+quarto"
        ),
    ),
    _Rule(
        Department.SPA,
        "spa_booking",
        "Spa booking request",
        _words(r"spa|massages?|facial|sauna|masajes?|massaggi?o?|massagem|treatments?"),
    ),
    _Rule(
        Department.LAUNDRY,
        "laundry_request",
        "Laundry or pressing",
        _words(
            r"laundry|dry\s?-?clean\w*|press(?:ed|ing)?\s+(?:my|a|the)|(?:suit|shirt|dress)\s+pressed"
            r"|lavanderia|blanchisserie|pressing|wascherei|waschen"
        ),
    ),
    _Rule(
        Department.CONCIERGE,
        "transport_request",
        "Transport or luggage",
        _words(
            r"taxis?|cab|uber|airport\s+transfer|luggage|bags?|suitcases?|valet|parking|my\s+car"
            r"|equipaje|maletas?|bagages?|valises?|gepack|koffer|bagagli?o?|valigi[ae]|bagagem|malas?"
        ),
    ),
    _Rule(
        Department.CONCIERGE,
        "concierge_request",
        "Local recommendation or booking",
        _words(
            r"recommend\w*|restaurants?|tickets?|tours?|theatre|museums?|book\s+(?:a|us|me)\s+table"
            r"|sightseeing|restaurantes?|entradas|billets?|empfehl\w+|ristorant[ei]|bigliett[oi]"
        ),
    ),
    _Rule(
        Department.FRONT_DESK,
        "stay_management",
        "Check-out or check-in time",
        _words(
            r"(?:late|early)\s+(?:check[\s-]?(?:out|in)|departure|arrival)|check[\s-]?(?:out|in)"
            r"|salida\s+tardia|depart\s+tardif|spater\s+auschecken|spate\w*\s+abreise"
            r"|partenza\s+posticipata|saida\s+tardia"
        ),
    ),
    _Rule(
        Department.FRONT_DESK,
        "stay_management",
        "Room, key or bill question",
        _words(
            r"key\s?cards?|room\s+key|locked\s+out|(?:my|the|our)\s+bill|invoice|receipt|charged?"
            r"|refund|(?:change|switch|move|another|different)\s+rooms?|wi-?fi|wake[\s-]?up\s+call"
            r"|factura|cuenta|facture|rechnung|schlussel|fattura|conto|fatura|conta"
        ),
    ),
    _Rule(
        Department.RESERVATIONS,
        "reservation_change",
        "Change to the booking",
        _words(
            r"extend\s+(?:my|our|the)\s+stay|(?:extra|another|more)\s+nights?|cancel\s+(?:my|our)"
            r"|(?:stay|leave)\s+(?:a\s+day\s+)?(?:longer|earlier)"
        ),
    ),
]

_FRUSTRATED = _words(
    r"ridiculous|unacceptable|disgusting|terrible|awful|appalling|angry|furious|fed\s+up"
    r"|disappoint\w+|worst|complain\w*|complaint|still\s+(?:not|no|waiting|hasn'?t|isn'?t)"
    r"|inaceptable|terrible|verguenza|inacceptable|inadmissible|unmoglich|inakzeptabel"
    r"|inaccettabile|vergogna|inaceitavel|pessimo"
)

_THANKS = re.compile(
    normalise(
        r"\W*(?:ok(?:ay)?|great|perfect|lovely|brilliant|no|yes)?\W*"
        r"(?:thanks?(?:\s+you)?|cheers|gracias|merci|danke|grazie|obrigad[oa])"
        r"(?:\W+(?:so|very|much|a\s+lot|again|for\s+your\s+help|all|everyone|muchas|beaucoup|schon"
        r"|sehr|mille|muito))*\W*"
    ),
    re.I,
)

_MAX_ACTIONS = 3


def is_thanks(text: str) -> bool:
    """True when the whole message is a thank-you, which needs no task."""
    return bool(_THANKS.fullmatch(normalise(text)))


def classify_by_rules(text: str) -> Classification:
    plain = normalise(text)
    details = one_line(text, 500)
    sentiment = "frustrated" if _FRUSTRATED.search(plain) else "neutral"

    actions: list[DepartmentAction] = []
    intents: list[str] = []
    for rule in _RULES:
        if len(actions) == _MAX_ACTIONS:
            break
        if any(a.department == rule.department for a in actions) or not rule.pattern.search(plain):
            continue
        actions.append(
            DepartmentAction(
                department=rule.department,
                summary=rule.title,
                details=details,
                priority=rule.priority,
            )
        )
        intents.append(rule.intent)

    if actions:
        intent = intents[0] if len(set(intents)) == 1 else "multi_request"
        return Classification(actions=actions, intent=intent, sentiment=sentiment)

    return Classification(
        actions=[
            DepartmentAction(
                department=Department.FRONT_DESK,
                summary="Guest message needs a reply",
                details=details,
            )
        ],
        intent="unclassified",
        sentiment=sentiment,
        understood=False,
    )
