"""Unit tests for the SQLite document store (no running server needed)."""
import asyncio
from datetime import datetime, timezone

import pytest
from bson import ObjectId

from docstore import AsyncDocStore, DocStore, DuplicateKeyError


@pytest.fixture
def store(tmp_path):
    s = DocStore(str(tmp_path / "t.db"))
    yield s
    s.close()


def test_insert_find_roundtrip_types(store):
    when = datetime(2026, 1, 2, 3, 4, 5, tzinfo=timezone.utc)
    res = store.users.insert_one({"email": "a@b.c", "created_at": when, "tags": ["x"], "ref": ObjectId()})
    assert isinstance(res.inserted_id, ObjectId)
    doc = store.users.find_one({"_id": res.inserted_id})
    assert doc["email"] == "a@b.c" and doc["created_at"] == when and doc["tags"] == ["x"]
    assert isinstance(doc["ref"], ObjectId)


def test_none_matches_missing_and_null(store):
    store.sessions.insert_many([{"t": 1}, {"t": 2, "project_id": None}, {"t": 3, "project_id": "p"}])
    assert sorted(d["t"] for d in store.sessions.find({"project_id": None}).to_list(None)) == [1, 2]
    assert [d["t"] for d in store.sessions.find({"project_id": "p"}).to_list(None)] == [3]


def test_sort_limit_and_multi_key(store):
    store.skills.insert_many([
        {"name": "b", "builtin": False}, {"name": "a", "builtin": True}, {"name": "c", "builtin": True},
    ])
    docs = store.skills.find().sort([("builtin", -1), ("name", 1)]).to_list(300)
    assert [d["name"] for d in docs] == ["a", "c", "b"]
    assert [d["name"] for d in store.skills.find().sort("name", -1).to_list(2)] == ["c", "b"]


def test_projection_include_and_exclude(store):
    store.users.insert_one({"user_id": "u1", "email": "e", "password_hash": "h"})
    assert store.users.find_one({"user_id": "u1"}, {"_id": 0, "password_hash": 0}) == {"user_id": "u1", "email": "e"}
    inc = store.users.find_one({}, {"email": 1})
    assert set(inc) == {"_id", "email"}


def test_update_set_and_upsert(store):
    r = store.settings.update_one({"key": "global"}, {"$set": {"a": 1}}, upsert=True)
    assert r.upserted_id is not None
    store.settings.update_one({"key": "global"}, {"$set": {"b": 2}}, upsert=True)
    assert store.settings.count_documents({}) == 1
    doc = store.settings.find_one({"key": "global"})
    assert doc["a"] == 1 and doc["b"] == 2
    assert store.settings.update_one({"key": "nope"}, {"$set": {"a": 1}}).matched_count == 0


def test_in_filter_delete_and_count(store):
    ids = store.actions.insert_many([{"n": i, "project_id": "p"} for i in range(5)]).inserted_ids
    got = store.actions.find({"_id": {"$in": ids[:2]}}).to_list(100)
    assert sorted(d["n"] for d in got) == [0, 1]
    assert store.actions.delete_one({"project_id": "p"}).deleted_count == 1
    assert store.actions.delete_many({"project_id": "p"}).deleted_count == 4
    assert store.actions.count_documents({}) == 0


def test_replace_one_keeps_id(store):
    oid = store.providers.insert_one({"name": "x", "api_key": "raw"}).inserted_id
    store.providers.replace_one({"_id": oid}, {"_id": oid, "name": "x", "api_key": "enc:..."})
    assert store.providers.find_one({"_id": oid})["api_key"] == "enc:..."


def test_unique_index(store):
    store.users.create_index("email", unique=True)
    store.users.insert_one({"email": "a"})
    with pytest.raises(DuplicateKeyError):
        store.users.insert_one({"email": "a"})


def test_bool_filter_pushdown(store):
    store.skills.insert_many([{"name": "a", "builtin": True}, {"name": "b", "builtin": False}])
    assert [d["name"] for d in store.skills.find({"builtin": True}).to_list(None)] == ["a"]


def test_persists_across_connections(tmp_path):
    path = str(tmp_path / "p.db")
    s = DocStore(path)
    s.memories.insert_one({"content": "oi"})
    s.close()
    assert DocStore(path).memories.find_one({})["content"] == "oi"


def test_async_facade(tmp_path):
    async def run():
        db = AsyncDocStore(str(tmp_path / "a.db"))
        res = await db.messages.insert_one({"session_id": "s", "created_at": "2"})
        await db.messages.insert_one({"session_id": "s", "created_at": "1"})
        docs = await db.messages.find({"session_id": "s"}).sort("created_at", 1).to_list(10)
        assert [d["created_at"] for d in docs] == ["1", "2"]
        assert (await db.messages.find_one({"_id": res.inserted_id}))["created_at"] == "2"
        db.close()

    asyncio.run(run())


def test_sort_and_limit_in_sql_keep_the_python_order():
    import random
    from docstore import Cursor, DocStore, _get, _normalize_sort, _sort_key
    random.seed(5)
    db = DocStore(":memory:")
    for _ in range(500):
        d = {"p": random.choice([None, "a", "b"]), "t": random.choice([None, 1, 2.5, "x", True]), "at": f"2026-10-0{random.randint(1, 9)}"}
        if random.random() < 0.2:
            d.pop("p")
        db.items.insert_one(d)
    for flt, sort, n in [({"p": None}, ("at", -1), 50), ({"p": "a"}, ("t", 1), None), ({}, ([("t", -1), ("at", 1)],), 30)]:
        fast = [d["_id"] for d in db.items.find(flt).sort(*sort).to_list(n)]
        docs = list(db.items._rows(flt))
        for f, dr in reversed(_normalize_sort(*sort)):
            docs.sort(key=lambda d: _sort_key(_get(d, f)), reverse=dr < 0)
        assert fast == [d["_id"] for d in docs][:n if n is not None else None]


def test_prune_keeps_the_newest():
    from docstore import DocStore
    db = DocStore(":memory:")
    for i in range(50):
        db.logs.insert_one({"created_at": f"2026-10-{i:02d}"})
    v = db.logs.version
    assert db.logs.prune("created_at", 10, before="2026-10-05") == 40
    left = sorted(d["created_at"] for d in db.logs.find({}).to_list())
    assert left == [f"2026-10-{i:02d}" for i in range(40, 50)] and db.logs.version > v
