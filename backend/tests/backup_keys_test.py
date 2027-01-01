"""The keys in the backup: locked by his password they come back on another install; without it, they don't."""
import io
import json
import os
import socket
import sqlite3
import subprocess
import sys
import time
import uuid
import zipfile

import requests

sys.path.insert(0, os.path.dirname(__file__))
from reading_test import API, BASE_URL, TMP, client  # noqa: F401  (client is the fixture)


def another_install():
    """A LUMNA installed from scratch: its own data and its own SECRETS_KEY."""
    with socket.socket() as k:
        k.bind(("127.0.0.1", 0))
        port = k.getsockname()[1]
    at, base = f"{TMP}/outra-{uuid.uuid4().hex[:5]}", f"http://127.0.0.1:{port}"
    os.makedirs(f"{at}/ws")
    env = {**os.environ, "SQLITE_PATH": f"{at}/h.db", "WORKSPACE_ROOT": f"{at}/ws", "JWT_SECRET": "c" * 64, "SECRETS_KEY": "d" * 64, "ADMIN_EMAIL": "t@t.app", "ADMIN_PASSWORD": "teste-123", "CORS_ORIGINS": base, "HARNESS_PORT": str(port)}
    app = subprocess.Popen([sys.executable, "-m", "uvicorn", "server:app", "--port", str(port)], cwd=os.path.join(os.path.dirname(__file__), ".."), env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    s = requests.Session()
    s.trust_env = False
    s.headers["Origin"] = base
    for _ in range(100):
        try:
            s.headers["Authorization"] = f"Bearer {s.post(f'{base}/api/auth/login', json={'email': 't@t.app', 'password': 'teste-123'}, timeout=15).json()['access_token']}"
            break
        except requests.ConnectionError:
            time.sleep(0.2)
    return app, s, f"{base}/api"


def backup(client, password=""):
    url = client.post(f"{API}/backup/download-token", json={"files": False, "password": password}).json()["url"]
    assert password == "" or password not in url
    return client.get(f"{BASE_URL}{url}").content


def test_the_signing_key_survives_a_new_install(client):
    client.get(f"{API}/github/secrets")
    db = sqlite3.connect(f"{TMP}/h.db", timeout=20)
    sealed = next(k for (d,) in db.execute("select doc from c_providers") if (k := json.loads(d)["api_key"]))  # "k", as this install keeps it
    db.execute("create table if not exists c_github_secrets (id text primary key, doc text not null)")
    sid = uuid.uuid4().hex[:24]
    db.execute("insert into c_github_secrets values (?, ?)", (sid, json.dumps({"_id": sid, "repo": "eric/receitas", "name": "SIGNING_SEED", "value": sealed, "created_at": "2027-01-01T00:00:00+00:00", "sent": True})))
    db.commit()
    assert client.get(f"{API}/github/secrets/{sid}").json()["value"] == "k"
    assert client.post(f"{API}/backup/download-token", json={"password": "curta"}).status_code == 400
    plain, locked = backup(client), backup(client, "minha-senha-boa")
    names = zipfile.ZipFile(io.BytesIO(locked)).namelist()
    assert "keys.json" in names and "keys.json" not in zipfile.ZipFile(io.BytesIO(plain)).namelist()

    app, s, api = another_install()
    try:
        send = lambda data, password="": s.post(f"{api}/backup/restore", files={"file": ("b.zip", data)}, data={"password": password})  # noqa: E731
        before = s.get(f"{api}/providers").json()
        wrong = send(locked, "outra-senha-qualquer")
        assert wrong.status_code == 400 and "Nada foi mudado" in wrong.text and s.get(f"{api}/providers").json() == before
        assert send(plain, "minha-senha-boa").status_code == 400
        assert send(plain).json()["keys_lost"] >= 2 and s.get(f"{api}/github/secrets/{sid}").json()["value"] == ""
        assert send(locked, "minha-senha-boa").json()["keys_lost"] == 0
        assert s.get(f"{api}/github/secrets/{sid}").json()["value"] == "k"
    finally:
        app.terminate()
        app.wait(10)
    assert client.post(f"{API}/backup/restore", files={"file": ("b.zip", plain)}).json()["keys_lost"] == 0  # same install, no password: as before
