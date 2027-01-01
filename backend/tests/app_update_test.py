"""The "Atualizar" button finding and downloading an APK published as a GitHub Release (android.yml).
In-process, against a tiny fake GitHub on localhost."""
import asyncio
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

os.environ.setdefault("SECRETS_KEY", "test")
os.environ.setdefault("SQLITE_PATH", "/tmp/lumna-update-import.db")
os.environ.setdefault("WORKSPACE_ROOT", "/tmp/lumna-update-ws")

APK = b"PK-fake-apk-bytes" * 1000
RELEASES = [
    {"tag_name": "dupla-90", "body": "branch: claude/x\nsha: cccccccc", "created_at": "x", "assets": [{"id": 12, "name": "lumna-dupla-90.apk", "size": 10}]},
    {"tag_name": "beta-81", "body": "branch: beta\nsha: bbbbbbbb", "created_at": "x", "assets": [{"id": 11, "name": "lumna-beta-81.apk", "size": 10}]},
    {"tag_name": "apk-80", "body": "branch: outra\nsha: ffffffff", "created_at": "x", "assets": [{"id": 9, "name": "lumna-80.apk", "size": 10}]},
    {"tag_name": "apk-79", "body": "branch: main\nsha: abcdef1234", "created_at": "x", "assets": [{"id": 7, "name": "lumna-79.apk", "size": len(APK)}]},
    {"tag_name": "apk-78", "body": "branch: main\nsha: 1111111", "created_at": "x", "assets": [{"id": 6, "name": "lumna-78.apk", "size": 10}]},
    {"tag_name": "v1.0", "body": "branch: main", "created_at": "x", "assets": []},
]


class Fake(BaseHTTPRequestHandler):
    seen: list = []

    def log_message(self, *a):
        pass

    def _json(self, data):
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        Fake.seen.append((self.path, self.headers.get("Authorization"), self.headers.get("Accept")))
        if self.path.startswith("/repos/o/r/releases/assets/7"):
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{self.server.server_port}/blob")
            self.end_headers()
        elif self.path == "/blob":
            self.send_response(200)
            self.send_header("Content-Length", str(len(APK)))
            self.end_headers()
            self.wfile.write(APK)
        elif self.path.startswith("/repos/o/r/releases"):
            self._json(RELEASES)
        elif self.path.startswith("/repos/o/r/compare/"):
            self._json({"commits": [{"commit": {"message": "Chat passa sozinha para o Planner [skip ci]"}}]})
        else:
            self.send_response(404)
            self.end_headers()


@pytest.fixture
def upd(tmp_path, monkeypatch):
    srv = HTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    import app_update
    monkeypatch.setattr(app_update, "GH", f"http://127.0.0.1:{srv.server_port}")
    monkeypatch.setattr(app_update, "UPDATE_DIR", tmp_path / "upd")
    monkeypatch.setattr(app_update, "DESKTOP", "")
    monkeypatch.setattr(app_update, "EXT", ".apk")
    monkeypatch.setattr(app_update, "current", lambda: {"run": 77, "sha": "dc7ad90", "build": "77-dc7ad90", "repo": "o/r", "branch": "main", "android": True, "desktop": None})

    async def token():
        return "tok", None
    monkeypatch.setattr(app_update, "_token", token)
    Fake.seen = []
    yield app_update
    srv.shutdown()


def run(coro):
    return asyncio.new_event_loop().run_until_complete(coro)


def test_finds_the_newest_release_of_its_branch_and_downloads_the_apk(upd):
    info = run(upd.check())
    assert info["available"] and info["latest"]["run"] == 79 and info["latest"]["asset_id"] == 7  # not apk-80 (other branch)
    assert info["latest"]["sha"] == "abcdef1" and info["changes"] == ["Chat passa sozinha para o Planner"]
    run(upd._download("o/r", None, 79, 0, 7))
    assert upd._job["state"] == "ready", upd._job
    assert (upd.UPDATE_DIR / "lumna-79.apk").read_bytes() == APK
    asset_req = next(s for s in Fake.seen if s[0].startswith("/repos/o/r/releases/assets/7"))
    assert asset_req[1] == "Bearer tok" and asset_req[2] == "application/octet-stream"
    blob_req = next(s for s in Fake.seen if s[0] == "/blob")
    assert blob_req[1] is None  # the token never goes to the storage host


@pytest.mark.parametrize("branch,latest,asset", [("beta", 81, 11), ("claude/x", 90, 12)])
def test_the_separate_apps_follow_their_own_releases(upd, monkeypatch, branch, latest, asset):
    monkeypatch.setattr(upd, "current", lambda: {"run": 77, "sha": "dc7ad90", "build": "77-dc7ad90", "repo": "o/r", "branch": branch, "android": True, "desktop": None})
    info = run(upd.check())
    assert info["available"] and info["latest"]["run"] == latest and info["latest"]["asset_id"] == asset
