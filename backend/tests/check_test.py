"""The general check of 2027-01-01: each fault found stays fixed."""
import os
import subprocess
import sys
import threading
import time
import uuid

import pytest

from reading_test import API, ROOT, client  # noqa: F401


@pytest.fixture()
def place(client):
    folder = f"check-{uuid.uuid4().hex[:6]}"
    p = client.post(f"{API}/projects", json={"name": "Check", "folder": folder}).json()
    yield p, os.path.join(ROOT, folder)
    client.delete(f"{API}/projects/{p['id']}")


def test_a_backup_with_an_odd_line_break_comes_back(client, place):
    text = "um\u2028dois\u0085três\u2029fim"
    client.post(f"{API}/projects/{place[0]['id']}/memories", json={"content": text})
    url = client.post(f"{API}/backup/download-token", json={}).json()["url"]
    raw = client.get(API.replace("/api", "") + url).content
    r = client.post(f"{API}/backup/restore", files={"file": ("b.zip", raw, "application/zip")})
    assert r.status_code == 200, r.text
    assert client.get(f"{API}/projects/{place[0]['id']}/memories").json()[0]["content"] == text


def test_a_huge_line_does_not_hang_the_app(client, place):
    with open(f"{place[1]}/app.py", "w") as f:
        f.write("import time\nprint('x' * 300000, flush=True)\nprint('depois', flush=True)\ntime.sleep(60)\n")
    ap = client.post(f"{API}/projects/{place[0]['id']}/processes", json={"command": "python3 app.py"}).json()
    for _ in range(40):
        lines = [x["line"] for x in client.get(f"{API}/processes/{ap['id']}/logs").json()["lines"]]
        if "depois" in lines:
            break
        time.sleep(0.2)
    client.post(f"{API}/processes/{ap['id']}/stop")
    assert "depois" in lines and max(map(len, lines)) <= 2000


def test_two_taps_run_once(client, place):
    import docstore
    from reading_test import TMP
    with open(f"{place[1]}/conta.py", "w") as f:
        f.write("import time\nopen('vezes.txt', 'a').write('x')\ntime.sleep(1.5)\n")
    store = docstore.DocStore(f"{TMP}/h.db") if hasattr(docstore, "DocStore") else None
    if store is None:
        pytest.skip("sem acesso ao banco")
    aid = str(store["actions"].insert_one({"project_id": place[0]["id"], "type": "command", "command": "python3 conta.py", "status": "pending", "created_at": "2027"}).inserted_id)
    codes = []
    taps = [threading.Thread(target=lambda: codes.append(client.post(f"{API}/actions/{aid}/approve", json={}).status_code)) for _ in range(2)]
    for t in taps:
        t.start()
        time.sleep(0.4)
    for t in taps:
        t.join()
    assert sorted(codes) == [200, 409]
    assert open(f"{place[1]}/vezes.txt").read() == "x"


def test_no_model_is_told_and_not_a_crash(client, place):
    s = client.post(f"{API}/sessions", json={"project_id": place[0]["id"], "mode": "chat"}).json()
    from reading_test import talk
    talk(client, place[0], "oi", ["olá"], sid=s["id"])
    old = client.get(f"{API}/settings").json()["routing"]
    dead = client.post(f"{API}/providers", json={"name": "morto", "base_url": "http://127.0.0.1:9/v1", "api_key": "k", "models": ["m"]}).json()["id"]
    client.put(f"{API}/settings", json={"routing": {k: {"provider_id": dead, "model": "m"} for k in old}})
    try:
        r = client.post(f"{API}/sessions/{s['id']}/extract-memory")
        assert r.status_code == 502 and "morto" in r.json()["detail"]
    finally:
        client.put(f"{API}/settings", json={"routing": old})
        client.delete(f"{API}/providers/{dead}")


def test_a_project_that_goes_leaves_its_conversations(client):
    p = client.post(f"{API}/projects", json={"name": "Some", "folder": f"some-{uuid.uuid4().hex[:6]}"}).json()
    s = client.post(f"{API}/sessions", json={"project_id": p["id"], "mode": "chat"}).json()
    loose = lambda: [x["id"] for x in client.get(f"{API}/sessions", params={"project_id": "none"}).json()]
    assert s["id"] not in loose()
    client.delete(f"{API}/projects/{p['id']}")
    assert s["id"] in loose()


def _alone(code: str, tmp_path) -> str:
    """Runs a piece in a Python of its own, with its own database."""
    env = {**os.environ, "SQLITE_PATH": f"{tmp_path}/h.db", "WORKSPACE_ROOT": f"{tmp_path}/ws", "JWT_SECRET": "a" * 64, "SECRETS_KEY": "b" * 64, "ADMIN_EMAIL": "t@t.app", "ADMIN_PASSWORD": "teste-123",
           "CORS_ORIGINS": "http://x", "YEELIGHT_ALLOW_LOOPBACK": "1"}
    os.makedirs(f"{tmp_path}/ws", exist_ok=True)
    r = subprocess.run([sys.executable, "-c", code], cwd=os.path.join(os.path.dirname(__file__), ".."), env=env, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr[-2000:]
    return r.stdout


def test_what_he_deleted_stays_deleted(tmp_path):
    out = _alone("""
import asyncio
from core import db
from seed import seed
async def main():
    await seed()
    print(await db.projects.count_documents({}), await db.providers.count_documents({}))
    await db.projects.delete_many({}); await db.providers.delete_many({}); await db.skills.delete_many({})
    await seed()
    print(await db.projects.count_documents({}), await db.providers.count_documents({}), await db.skills.count_documents({}))
asyncio.run(main())
""", tmp_path)
    assert out.split() == ["1", "1", "0", "0", "0"]


def test_an_old_lamp_schedule_does_not_light_it_now(tmp_path):
    out = _alone("""
import asyncio
from datetime import datetime, timedelta, timezone
import yeelight
from core import db
async def main():
    sent = []
    async def power(d, on): sent.append(d["name"])
    yeelight.set_power = power
    d = await db.devices.insert_one({"kind": "yeelight", "name": "sala", "ip": "127.0.0.1"})
    for h in (9, 0):
        at = (datetime.now(timezone.utc) - timedelta(hours=h, seconds=5)).isoformat()
        await db.light_jobs.insert_one({"status": "pending", "at": at, "on": True, "devices": [str(d.inserted_id)]})
    await yeelight.run_due()
    print(sent, sorted([j["status"] for j in await db.light_jobs.find({}).to_list(9)]))
asyncio.run(main())
""", tmp_path)
    assert out.strip() == "['sala'] ['done', 'failed']"


def test_keys_of_another_install_are_not_erased(tmp_path):
    out = _alone("""
import asyncio
import server
from core import db
async def main():
    await db.providers.insert_one({"name": "a", "base_url": "http://x", "api_key": "enc:de-outra-instalacao", "models": []})
    await db.providers.insert_one({"name": "b", "base_url": "http://x", "api_key": "aberta", "models": []})
    await server.encrypt_secrets_at_rest()
    print([d["api_key"][:10] for d in await db.providers.find({}).sort("name", 1).to_list(9)])
asyncio.run(main())
""", tmp_path)
    assert out.strip().startswith("['enc:de-out', 'enc:") and "abert" not in out


def test_the_voice_has_only_his_words(tmp_path):
    out = _alone("""
import asyncio, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
got = {}
class Fish(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        got.update(model=self.headers["model"], body=self.rfile.read(int(self.headers["Content-Length"])).decode("latin-1"))
        out = b'{"text": "<|speaker:0|> Oi Emma, <|speaker:1|> tudo bem?"}'
        self.send_response(200); self.send_header("Content-Length", str(len(out))); self.end_headers(); self.wfile.write(out)
srv = HTTPServer(("127.0.0.1", 0), Fish); threading.Thread(target=srv.serve_forever, daemon=True).start()
import voice
from core import get_settings, db
voice.FISH_BASE = f"http://127.0.0.1:{srv.server_port}"
async def main():
    s = await get_settings(); s.voice.api_key = "k"; s.voice.asr_model = "transcribe-1"
    async def mine(): return s
    voice.get_settings = mine
    print(await voice.transcribe(b"x", "a.ogg", "audio/ogg"), "|", got["model"], "|", "diarize" in got["body"], "tag_audio_events" in got["body"])
asyncio.run(main())
""", tmp_path)
    assert out.strip() == "Oi Emma, tudo bem? | transcribe-2-pro | True True"


def test_a_commit_whose_push_failed_can_still_go(tmp_path):
    out = _alone(f"""
import asyncio, os, subprocess
import github
from core import Project
ws = "{tmp_path}/ws/p"; far = "{tmp_path}/far.git"
g = lambda *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a], check=True, capture_output=True)
g("init", "-q", "--bare", far); g("init", "-q", "-b", "main", ws)
open(ws + "/a.txt", "w").write("1"); g("-C", ws, "add", "."); g("-C", ws, "commit", "-qm", "um"); g("-C", ws, "remote", "add", "origin", far); g("-C", ws, "push", "-q", "origin", "main")
async def token(): return "", {{"name": "t", "email": "t@t"}}
github._token = token
real = github.run_git
async def main():
    p = Project(name="p", folder="p")
    print(await github._unsent(ws))
    open(ws + "/a.txt", "w").write("2")
    async def down(args, *a, **k): return (1, "sem rede") if args[0] == "push" else await real(args, *a, **k)
    github.run_git = down
    print((await github.execute_push(p, "dois"))[0], await github._unsent(ws))
    async def up(args, *a, **k): return (0, "") if args[0] == "push" and not g("-C", ws, "push", "-q", "origin", "HEAD").returncode else await real(args, *a, **k)
    github.run_git = up
    print((await github.execute_push(p, "dois"))[0], await github._unsent(ws))
asyncio.run(main())
""", tmp_path)
    assert out.split() == ["False", "False", "True", "True", "False"]
