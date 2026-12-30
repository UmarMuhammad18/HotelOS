"""Tests for JSONFileStore — concurrency, atomicity, delete."""

from __future__ import annotations

import json
import threading

from app.memory.guest_memory import GuestMemory
from app.memory.store import InMemoryStore, JSONFileStore
from app.models import AccessibilityNeeds, GuestProfile


def _profile(guest_id: str, name: str = "Test Guest") -> GuestProfile:
    return GuestProfile(guest_id=guest_id, full_name=name)


def test_upsert_then_get_round_trip(tmp_path):
    store = JSONFileStore(str(tmp_path / "mem.json"))
    store.upsert(_profile("g1", "Ada"))
    out = store.get("g1")
    assert out is not None
    assert out.guest_id == "g1"
    assert out.full_name == "Ada"


def test_get_missing_returns_none(tmp_path):
    store = JSONFileStore(str(tmp_path / "mem.json"))
    assert store.get("nope") is None


def test_concurrent_upserts_do_not_lose_entries(tmp_path):
    store = JSONFileStore(str(tmp_path / "mem.json"))
    n = 50

    def writer(i: int) -> None:
        store.upsert(_profile(f"g-{i}", f"Guest {i}"))

    threads = [threading.Thread(target=writer, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    for i in range(n):
        assert store.get(f"g-{i}") is not None, f"missing g-{i}"


def test_delete_returns_true_when_removed(tmp_path):
    store = JSONFileStore(str(tmp_path / "mem.json"))
    store.upsert(_profile("g1"))
    assert store.delete("g1") is True
    assert store.get("g1") is None


def test_delete_missing_returns_false(tmp_path):
    store = JSONFileStore(str(tmp_path / "mem.json"))
    assert store.delete("nope") is False


def test_file_is_valid_json_after_concurrent_writes(tmp_path):
    path = tmp_path / "mem.json"
    store = JSONFileStore(str(path))

    def writer(i: int) -> None:
        store.upsert(_profile(f"g-{i}"))

    threads = [threading.Thread(target=writer, args=(i,)) for i in range(20)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    data = json.loads(path.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    assert len(data) == 20


def test_corrupt_file_is_set_aside(tmp_path):
    path = tmp_path / "mem.json"
    path.write_text("{not json", encoding="utf-8")
    store = JSONFileStore(str(path))
    assert store.get("g1") is None
    store.upsert(_profile("g1"))
    assert store.get("g1") is not None
    assert (tmp_path / "mem.json.corrupt").exists()


def test_in_memory_store_is_bounded_and_isolated():
    store = InMemoryStore(max_guests=2)
    for i in range(3):
        store.upsert(_profile(f"g{i}"))
    assert store.get("g0") is None
    copy = store.get("g2")
    copy.preferences["pillow"] = "foam"
    assert store.get("g2").preferences == {}


def test_contact_and_accessibility_details_are_not_stored(tmp_path):
    path = tmp_path / "mem.json"
    GuestMemory(JSONFileStore(str(path))).upsert_from_reservation(
        GuestProfile(
            guest_id="g1",
            full_name="Ada",
            email="ada@example.com",
            phone="0123456789",
            accessibility=AccessibilityNeeds(registered_disability=True, notes="private note"),
        )
    )
    text = path.read_text(encoding="utf-8")
    for private in ("example.com", "0123456789", "private note"):
        assert private not in text
    assert path.stat().st_mode & 0o077 == 0


def test_callers_preferences_and_history_are_merged():
    memory = GuestMemory(InMemoryStore())
    first = GuestProfile(guest_id="g1", full_name="Ada", past_requests=["extra towels"])
    memory.upsert_from_reservation(first)
    memory.record_request("g1", "AC broken", intent="maintenance_issue")
    saved = memory.upsert_from_reservation(
        first.model_copy(update={"preferences": {"pillow": "foam"}})
    )
    assert saved.preferences == {"pillow": "foam"}
    assert saved.past_requests[0] == "extra towels"
    assert len(saved.past_requests) == 2


def test_concurrent_requests_are_all_recorded():
    memory = GuestMemory(InMemoryStore())
    memory.upsert_from_reservation(_profile("g1"))
    threads = [
        threading.Thread(target=memory.record_request, args=("g1", f"r{i}")) for i in range(40)
    ]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(memory.get_profile("g1").past_requests) == 40
