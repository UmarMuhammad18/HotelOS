"""The HTTP contract, driven through the real app."""

import json
import logging
import threading
import time

import pytest
from fastapi.testclient import TestClient

from app.llm.client import FakeLLM
from app.main import create_app
from app.utils.tracing import MAX_BODY_BYTES

STAY = {
    "guest": {
        "guest_id": "g1",
        "full_name": "Ada Lovelace",
        "email": "ada@example.com",
        "language": "en",
        "accessibility": {"registered_disability": False, "mobility_aid": "none"},
    },
    "room_number": "412",
    "check_in": "2026-04-23",
    "check_out": "2026-04-25",
    "reservation_id": "r1",
}


def event(text, **stay):
    return {
        "event": {
            "channel": "guest_chat",
            "reservation_id": "r1",
            "room_number": "412",
            "guest_id": "g1",
            "text": text,
        },
        "stay": {**STAY, **stay},
    }


class SlowLLM:
    """Ignores every timeout, like a provider that keeps the socket open."""

    def __init__(self, seconds=3.0):
        self.seconds = seconds
        self.calls = 0

    def classify_json(self, system, user):
        self.calls += 1
        time.sleep(self.seconds)
        return {}

    def reply_text(self, system, user):
        self.calls += 1
        time.sleep(self.seconds)
        return ""

    def ping(self):
        return False


class RaisingLLM:
    def __init__(self, error):
        self.error = error

    def classify_json(self, system, user):
        raise self.error

    reply_text = classify_json

    def ping(self):
        return False


@pytest.fixture
def client():
    return TestClient(create_app())


def assert_actionable(plan):
    assert plan["tool_calls"]
    for call in plan["tool_calls"]:
        assert call["tool"] in ("assignTask", "createMaintenanceTicket")
        assert call["args"]["department"] and call["args"]["title"]
    assert plan["guest_reply"]["message"]


def test_event_with_rules_only(client):
    plan = client.post("/v1/events", json=event("My AC is not working")).json()["plan"]
    assert_actionable(plan)
    assert plan["source"] == "rules"
    [call] = plan["tool_calls"]
    assert call["tool"] == "createMaintenanceTicket"
    assert call["args"]["roomNumber"] == "412"
    assert call["args"]["issueDescription"]
    assert set(plan) >= {"intent", "sentiment", "priority", "emergency", "events", "tool_calls",
                         "guest_reply", "memory_updates", "trace_id", "created_at"}  # fmt: skip


JUNK = [
    {},
    {"actions": None},
    {"actions": "housekeeping"},
    {"actions": [None, 3, []]},
    {"actions": [{"department": "nope"}]},
    {"actions": [{"department": ["housekeeping"]}]},
    [],
    None,
    "text",
]


@pytest.mark.parametrize("junk", JUNK, ids=repr)
def test_junk_from_the_model_falls_back(junk):
    class Junk(FakeLLM):
        def classify_json(self, system, user):
            return junk

    plan = TestClient(create_app(Junk())).post("/v1/events", json=event("towels please"))
    assert_actionable(plan.json()["plan"])
    assert plan.json()["plan"]["source"] == "rules"


@pytest.mark.parametrize(
    "error", [RuntimeError("x"), TimeoutError(), ValueError("x"), KeyError("x"), MemoryError()]
)
def test_model_exceptions_fall_back(error):
    client = TestClient(create_app(RaisingLLM(error)))
    assert_actionable(client.post("/v1/events", json=event("towels please")).json()["plan"])


@pytest.mark.parametrize("path", ["/v1/events", "/v1/handover", "/v1/predict"])
def test_hung_model_stays_inside_the_budget(path):
    client = TestClient(create_app(SlowLLM()))
    body = {
        "/v1/events": event("towels please"),
        "/v1/handover": {"open_tasks": [{"title": "Fix tap"}]},
        "/v1/predict": {"guest_id": "g1", "preferences": {"pillow": "foam"}},
    }[path]
    start = time.monotonic()
    response = client.post(path, json=body, headers={"X-Advisor-Budget-Ms": "500"})
    assert time.monotonic() - start < 0.75
    assert response.status_code == 200


def test_emergencies_do_not_wait_behind_a_hung_model():
    client = TestClient(create_app(SlowLLM()))
    threads = [
        threading.Thread(
            target=client.post, args=("/v1/events",), kwargs={"json": event("towels please")}
        )
        for _ in range(70)
    ]
    for t in threads:
        t.start()
    time.sleep(0.1)
    start = time.monotonic()
    plan = client.post("/v1/events", json=event("There is a fire")).json()["plan"]
    elapsed = time.monotonic() - start
    for t in threads:
        t.join()
    assert plan["emergency"] is True
    assert elapsed < 1.5


@pytest.mark.parametrize("budget", ["", "abc", "-5", "0", "99999999", "²"])
def test_odd_budgets_are_accepted(client, budget):
    response = client.post(
        "/v1/events",
        json=event("towels"),
        headers={b"X-Advisor-Budget-Ms": budget.encode()},
    )
    assert response.status_code == 200


def test_emergency_route(client):
    stay = {**STAY, "guest": {**STAY["guest"], "accessibility": {
        "registered_disability": True, "mobility_aid": "wheelchair"}}}  # fmt: skip
    body = {"stay": stay, "source": "panic_button", "details": "Button pressed"}
    plan = client.post("/v1/emergency", json=body).json()["plan"]
    assert plan["emergency"] is True and plan["priority"] == "emergency"
    departments = [c["args"]["department"] for c in plan["tool_calls"]]
    assert departments == ["security", "front_desk", "accessibility"]
    assert "wheelchair" in plan["tool_calls"][2]["args"]["details"]


@pytest.mark.parametrize(
    ("status", "events"),
    [("pending", 0), ("assigned", 0), ("in_progress", 1), ("completed", 1), ("cancelled", 1)],
)
def test_task_status(client, status, events):
    stay = {**STAY, "guest": {**STAY["guest"], "language": "fr"}}
    body = {"task_id": "t1", "status": status, "stay": stay}
    plan = client.post("/v1/tasks/status", json=body).json()["plan"]
    assert len(plan["events"]) == events
    assert plan["tool_calls"] == []
    if events:
        assert plan["guest_reply"]["locale"] == "fr"


def test_unknown_task_status_is_refused(client):
    body = {"task_id": "t1", "status": "exploded", "stay": STAY}
    assert client.post("/v1/tasks/status", json=body).status_code == 422


def test_idempotency_key_is_per_route(client):
    headers = {"Idempotency-Key": "k1"}
    first = client.post("/v1/events", json=event("towels please"), headers=headers).json()
    again = client.post("/v1/events", json=event("towels please"), headers=headers).json()
    assert first == again
    body = {"stay": STAY, "source": "panic_button"}
    assert client.post("/v1/emergency", json=body, headers=headers).json()["plan"]["emergency"]


def test_simultaneous_retries_share_one_model_call():
    llm = SlowLLM(0.3)
    results = []
    with TestClient(create_app(llm)) as client:

        def send():
            r = client.post(
                "/v1/events", json=event("towels please"), headers={"Idempotency-Key": "same"}
            )
            results.append(r.json()["plan"]["created_at"])

        threads = [threading.Thread(target=send) for _ in range(5)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    assert len(set(results)) == 1
    assert llm.calls == 1


def test_rate_limit_spares_emergencies(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "2")
    client = TestClient(create_app())
    codes = [
        client.post(
            "/v1/events", json=event("towels"), headers={"X-Forwarded-For": f"10.0.0.{i}"}
        ).status_code
        for i in range(3)
    ]
    assert codes == [200, 200, 429]
    assert client.post("/v1/emergency", json={"stay": STAY, "source": "sos"}).status_code == 200


def test_long_message_is_shortened_not_refused(client):
    plan = client.post("/v1/events", json=event("towels " * 5000))
    assert plan.status_code == 200


def test_oversized_body_is_refused(client):
    assert client.post("/v1/events", content=b"x" * (MAX_BODY_BYTES + 1)).status_code == 413

    def chunks():
        for _ in range(20):
            yield b"x" * 50_000

    assert client.post("/v1/events", content=chunks()).status_code == 413


def test_validation_errors_do_not_echo_input(client):
    body = event("private message")
    body["event"]["channel"] = "private channel"
    response = client.post("/v1/events", json=body)
    assert response.status_code == 422
    assert "private" not in response.text


def test_trace_id(client):
    ok = client.get("/v1/health", headers={"X-Trace-Id": "abc-123"})
    assert ok.headers["x-trace-id"] == "abc-123"
    bad = client.get("/v1/health", headers={"X-Trace-Id": 'x" forged log entry'})
    assert "forged" not in bad.headers["x-trace-id"]
    plan = client.post("/v1/events", json=event("towels"), headers={"X-Trace-Id": "t-9"})
    assert plan.json()["plan"]["trace_id"] == "t-9"


def test_logs_hold_no_guest_data(capfd):
    llm = FakeLLM({"actions": [{"department": "x", "summary": "zebra"}]}, text="zebra")
    client = TestClient(create_app(llm))
    client.post("/v1/events", json=event("zebra towels please"))
    client.post("/v1/events", json=event("zebra fire"))
    client.post("/v1/predict", json={"guest_id": "g1", "preferences": {"zebra": True}})
    client.post("/v1/handover", json={"note": "zebra"})
    logging.getLogger().handlers[0].flush()
    logs = capfd.readouterr().err
    assert "plan_built" in logs
    for line in logs.strip().splitlines():
        json.loads(line)
    for private in ("zebra", "Lovelace", "ada@example.com"):
        assert private not in logs


def test_health(client):
    assert client.get("/v1/health").json()["status"] == "ok"
    deep = client.get("/v1/health/deep").json()
    assert (deep["status"], deep["mode"], deep["llm_reachable"]) == ("ok", "rules", False)
    down = TestClient(create_app(RaisingLLM(RuntimeError()))).get("/v1/health/deep").json()
    assert down["status"] == "degraded"


def test_guest_memory_routes(client):
    client.post("/v1/guests", json={"profile": STAY["guest"]})
    profile = client.get("/v1/guests/g1/memory").json()["profile"]
    assert profile["full_name"] == "Ada Lovelace" and profile["email"] is None
    assert client.delete("/v1/guests/g1").status_code == 400
    assert client.delete("/v1/guests/g1?confirm=true").json()["deleted"] is True
    assert client.get("/v1/guests/g1/memory").json()["profile"] is None
