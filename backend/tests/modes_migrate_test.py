"""The automatic migration from the old modes (now actions) to modes v2. In-process, on a temp database."""
import asyncio
import os

import pytest

os.environ.setdefault("SECRETS_KEY", "test")
os.environ.setdefault("SQLITE_PATH", "/tmp/lumna-migrate-import.db")
os.environ.setdefault("WORKSPACE_ROOT", "/tmp/lumna-migrate-ws")

import modes  # noqa: E402
from docstore import AsyncDocStore  # noqa: E402


@pytest.fixture
def store(tmp_path, monkeypatch):
    s = AsyncDocStore(str(tmp_path / "m.db"))
    monkeypatch.setattr(modes, "db", s)
    yield s
    s.close()


def run(coro):
    return asyncio.new_event_loop().run_until_complete(coro)


def test_old_custom_mode_becomes_a_mode_and_projects_follow(store):
    s = store.sync
    s.modes.insert_many([
        {"key": "historia", "name": "História", "engine": "chat", "files": True, "terminal": False, "icon": "BookOpen", "color": "#f472b6",
         "instructions": "MODO HISTÓRIA (escrita criativa): Ajude a escrever a saga.", "tools": ["web", "terminal"]},
        {"key": "plan", "instructions": "Planos curtos."},  # an edited factory one: its instructions go to the action
    ])
    s.projects.insert_many([{"name": "Saga", "modes": ["chat", "historia"]}, {"name": "App", "modes": ["chat", "plan", "build"]},
                            {"name": "Já migrado", "mode": "chat"}])
    run(modes.migrate())
    sets = s.mode_sets.find({}).to_list(None)
    assert len(sets) == 1
    h = sets[0]
    assert h["name"] == "História" and h["actions"] == ["chat", "plan", "build"] and h["color"] == "#f472b6"
    assert h["focus"] == "Ajude a escrever a saga." and h["tools"] == ["web"]  # no terminal: it never had one
    by = {p["name"]: p["mode"] for p in s.projects.find({}).to_list(None)}
    assert by == {"Saga": h["key"], "App": "padrao", "Já migrado": "chat"}
    assert s.actions_defs.find_one({"key": "plan"})["instructions"] == "Planos curtos."
    run(modes.migrate())  # runs once
    assert s.mode_sets.count_documents({}) == 1
