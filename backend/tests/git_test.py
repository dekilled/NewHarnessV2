"""Phase 6: Emma on Git and GitHub (git_tools.py), where a change goes (desk.py), copying and moving (file_tools.py).
GitHub here is a small stand-in: its API, and its repositories served by git itself over HTTP."""
import base64
import json
import os
import re
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

import reading_test
from reading_test import API, ROOT, TMP, Model, result, talk
from shell_test import work

nacl = pytest.importorskip("nacl.public")
KEY = nacl.PrivateKey.generate()
REPOS = f"{TMP}/github"


class GitHub(BaseHTTPRequestHandler):
    secrets, builds, asked, scopes = {}, [], [], {"all"}

    def log_message(self, *a):
        pass

    def send(self, code, body=None, **headers):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode() if body is not None else b""
        self.send_response(code)
        for k, v in headers.items():
            self.send_header(k.replace("_", "-"), v)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def git(self):
        path, _, query = self.path.partition("?")
        if "Authorization" not in self.headers:
            return self.send(401, None, WWW_Authenticate='Basic realm="git"')
        assert base64.b64decode(self.headers["Authorization"].split()[1]).decode().endswith(":" + "t" * 40)
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        env = {**os.environ, "GIT_PROJECT_ROOT": REPOS, "GIT_HTTP_EXPORT_ALL": "1", "PATH_INFO": path, "QUERY_STRING": query, "REQUEST_METHOD": self.command, "REMOTE_USER": "eric",
               "CONTENT_TYPE": self.headers.get("Content-Type") or "", "HTTP_CONTENT_ENCODING": self.headers.get("Content-Encoding") or ""}
        out = subprocess.run(["git", "http-backend"], input=body, env=env, capture_output=True).stdout
        head, _, data = out.partition(b"\r\n\r\n")
        heads = dict(x.split(": ", 1) for x in head.decode().split("\r\n"))
        self.send(int(heads.pop("Status", "200").split()[0]), data, **heads)

    def do_POST(self):
        if self.path.startswith("/eric/"):
            return self.git()
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])) or b"{}")
        GitHub.asked.append((self.path, body))
        if self.path == "/user/repos":
            if "administration" not in GitHub.scopes and "all" not in GitHub.scopes:
                return self.send(403, {"message": "Resource not accessible by personal access token"}, X_Accepted_GitHub_Permissions="administration=write")
            where = f"{REPOS}/eric/{body['name']}.git"
            if os.path.exists(where):
                return self.send(422, {"message": "Repository creation failed.", "errors": [{"message": "name already exists on this account"}]})
            subprocess.run(["git", "init", "-q", "--bare", "-b", "main", where], check=True)
            subprocess.run(["git", "config", "http.receivepack", "true"], cwd=where, check=True)
            return self.send(201, {"full_name": f"eric/{body['name']}", "private": body["private"]})
        self.send(404, {"message": "Not Found"})

    def do_PUT(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        name = self.path.rsplit("/", 1)[1]
        GitHub.secrets[name] = nacl.SealedBox(KEY).decrypt(base64.b64decode(body["encrypted_value"])).decode()
        self.send(201, {})

    def do_GET(self):
        p = self.path
        if p.startswith("/eric/"):
            return self.git()
        if p == "/user":
            return self.send(200, {"id": 7, "login": "eric", "name": "Eric"})
        if p.endswith("/secrets/public-key"):
            return self.send(200, {"key_id": "1", "key": base64.b64encode(bytes(KEY.public_key)).decode()})
        if "/actions/secrets/" in p:
            return self.send(200 if p.rsplit("/", 1)[1] in GitHub.secrets else 404, {"message": "Not Found"})
        if "/actions/runs?" in p:
            sha = re.search(r"head_sha=(\w+)", p).group(1)
            b = GitHub.builds[0] if GitHub.builds else None
            if not b:
                return self.send(200, {"workflow_runs": []})
            left = b["left"] = b["left"] - 1
            return self.send(200, {"workflow_runs": [{"id": b["id"], "workflow_id": 1, "name": "APK", "path": ".github/workflows/apk.yml", "run_number": b["id"], "head_sha": sha, "created_at": "2027-01-01T00:00:00Z",
                                                      "html_url": "https://github.com/x", "status": "completed" if left < 0 else "in_progress", "conclusion": b["end"] if left < 0 else None}]})
        if "/jobs" in p and p.endswith("/jobs"):
            b = GitHub.builds[0]
            return self.send(200, {"jobs": [{"id": 5, "name": "apk", "status": "completed" if b["left"] < 0 else "in_progress", "conclusion": b["end"] if b["left"] < 0 else None,
                                             "steps": [{"name": "Gradle", "status": "in_progress", "conclusion": b["end"]}]}]})
        if p.endswith("/logs"):
            return self.send(302, None, Location=f"http://127.0.0.1:{self.server.server_port}/blob")
        if p == "/blob":
            assert "Authorization" not in self.headers
            return self.send(200, b"2027-01-01T00:00:00.1Z ##[group]Run ./gradlew assembleRelease\n2027-01-01T00:00:01.1Z e: Main.kt:12:5 Unresolved reference: foo\n2027-01-01T00:00:02.1Z ##[error]Process completed with exit code 1.\n2027-01-01T00:00:03.1Z Post job cleanup.\n")
        if "/releases" in p:
            return self.send(200, [{"target_commitish": "main", "created_at": "2027-01-01T00:05:00Z", "html_url": "https://github.com/rel", "assets": [{"id": 9, "name": "receitas-1.apk", "size": 4_200_000}]}])
        if p.endswith("/artifacts"):
            return self.send(200, {"artifacts": []})
        self.send(404, {"message": "Not Found"})


GH = ThreadingHTTPServer(("127.0.0.1", 0), GitHub)
threading.Thread(target=GH.serve_forever, daemon=True).start()


@pytest.fixture(scope="module")
def client():
    at = f"http://127.0.0.1:{GH.server_port}"
    extra = {"LUMNA_GH_API": at, "LUMNA_GH_HOST": at, "LUMNA_CI_POLL": "0.2"}
    os.environ.update(extra)
    gen = reading_test.client.__wrapped__()
    s = next(gen)
    assert s.put(f"{API}/github/token", json={"token": "t" * 40}).status_code == 200
    yield s
    for k in extra:
        os.environ.pop(k)
    gen.close()


@pytest.fixture()
def make(client):
    made = []

    def new(name, files):
        folder = f"{name.lower()}-{uuid.uuid4().hex[:6]}"
        p = client.post(f"{API}/projects", json={"name": name, "folder": folder}).json()
        for k, v in files.items():
            path = os.path.join(ROOT, folder, k)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f:
                f.write(v if isinstance(v, bytes) else v.encode())
        made.append(p)
        return p
    yield new
    for p in made:
        client.delete(f"{API}/projects/{p['id']}")


def there(p, path):
    return os.path.exists(os.path.join(ROOT, p["folder"], path))


def server(repo, *args):
    return subprocess.run(["git", "--git-dir", f"{REPOS}/eric/{repo}.git", *args], capture_output=True, text=True).stdout


def ask(client, p, text, steps, sid, allow=True):
    """One turn with every question of the app answered the same way: (message, what it asked, events)."""
    return work(client, p, text, steps, decide=lambda ev: allow, sid=sid)[:3]


# ---------- where a change goes ----------
def test_reading_another_project_does_not_move_the_work(client, make):
    mine, example = make("Receitas", {"README.md": "x\n"}), make("Modelo", {"android/build.kts": "b\n"})
    sid = client.post(f"{API}/sessions", json={"project_id": None, "mode": "chat"}).json()["id"]
    talk(client, None, "no receitas, cria um plano.md", [("write_file", {"projeto": "Receitas", "caminho": "plano.md", "conteudo": "p"}), "Criei o plano.md."], sid=sid, fluid=True)
    m, _, _ = talk(client, None, "pode construir", [("read_file", {"projeto": "Modelo", "caminho": "android/build.kts"}), ("write_file", {"caminho": "android/app.kts", "conteudo": "a"}), "Criei o android/app.kts."], sid=sid, fluid=True)
    assert there(mine, "android/app.kts") and not there(example, "android/app.kts") and not m["check"]
    # Cleaning something up in the other one doesn't move it either.
    talk(client, None, "continua", [("write_file", {"projeto": "Modelo", "caminho": "nota.md", "conteudo": "n"}), ("write_file", {"caminho": "b.md", "conteudo": "b"}), "Criei o nota.md e o b.md."], sid=sid, fluid=True)
    assert there(mine, "b.md") and not there(example, "b.md")


def test_an_example_named_by_him_asks_her_to_say_where(client, make):
    mine, example = make("Receitas", {"README.md": "x\n"}), make("Modelo", {"a.kts": "b\n"})
    sid = client.post(f"{API}/sessions", json={"project_id": None, "mode": "chat"}).json()["id"]
    talk(client, None, "no receitas, cria um plano.md", [("write_file", {"projeto": "Receitas", "caminho": "plano.md", "conteudo": "p"}), "Criei o plano.md."], sid=sid, fluid=True)
    talk(client, None, "faz o build igual ao do modelo", [("write_file", {"caminho": "b.kts", "conteudo": "a"}), ("write_file", {"projeto": "Receitas", "caminho": "b.kts", "conteudo": "a"}), ("write_file", {"caminho": "c.kts", "conteudo": "a"}), "Criei o b.kts e o c.kts."], sid=sid, fluid=True)
    assert "só exemplo" in Model.seen[0]["messages"][0]["content"]
    assert there(mine, "b.kts") and there(mine, "c.kts") and not there(example, "b.kts") and not there(example, "c.kts")


# ---------- copy and move ----------
PNG = b"\x89PNG\r\n\x1a\n\x00\x00\xff\xfe"


def test_copies_a_folder_from_another_project_and_undoes_it(client, make):
    mine, example = make("Receitas", {"README.md": "x\n"}), make("Modelo", {"ui/a.css": "a{}\n", "ui/img/i.png": PNG, "ui/.env": "K=segredo-grande\n"})
    m, _, _ = talk(client, None, "no receitas, traz a pasta ui", [("copy_file", {"projeto": "Receitas", "de_projeto": "Modelo", "de": "ui", "para": "web/ui"}), "Copiei a pasta ui."], fluid=True)
    with open(os.path.join(ROOT, mine["folder"], "web/ui/img/i.png"), "rb") as f:
        assert f.read() == PNG
    assert there(mine, "web/ui/a.css") and not there(mine, "web/ui/.env") and there(example, "ui/a.css") and not m["check"]
    r = client.post(f"{API}/plans/{m['id']}/undo").json()
    assert r["undone"] == 2 and not r["kept"] and not there(mine, "web/ui/a.css") and not there(mine, "web/ui/img/i.png")


def test_moves_renames_and_undoes(client, make):
    p = make("Receitas", {"src/a.js": "1\n", "src/i.png": PNG, "b.js": "2\n"})
    m, _, _ = talk(client, p, "move src para app", [("move_file", {"de": "src", "para": "app/web"}), ("edit_file", {"caminho": "app/web/a.js", "trecho": "1", "novo": "3"}), ("move_file", {"de": "b.js", "para": "app/web/a.js"}), "Movi a pasta src para app/web."], fluid=True)
    assert there(p, "app/web/a.js") and there(p, "app/web/i.png") and not there(p, "src") and there(p, "b.js") and "já existe" in result()
    assert not client.post(f"{API}/plans/{m['id']}/undo").json()["kept"]
    with open(os.path.join(ROOT, p["folder"], "src/a.js")) as f:
        assert f.read() == "1\n"
    assert there(p, "src/i.png") and not there(p, "app/web/a.js")


# ---------- GitHub ----------
WORKFLOW = "on:\n  push:\njobs: {}\n"


def test_from_nothing_to_the_apk(client, make):
    GitHub.scopes, GitHub.secrets, GitHub.builds = {"all"}, {}, []
    p = make("Receitas", {"app.kt": "fun main() {}\n", ".env": "K=segredo-grande\n", ".github/workflows/apk.yml": WORKFLOW})
    name = p["folder"]
    sid = client.post(f"{API}/sessions", json={"project_id": p["id"], "mode": "chat"}).json()["id"]
    GitHub.builds = [{"id": 1, "left": 2, "end": "failure"}]
    m, asked, evs = ask(client, p, "põe no github e gera o apk", [
        ("github_repo", {}), ("github_secret", {"nome": "signing_seed"}), ("git_push", {}), ("git_push", {"mensagem": "Primeira versão"}), ("github_build", {}),
        "O build falhou: Main.kt linha 12 usa foo, que não existe."], sid)
    assert [a["shown"].split()[0] for a in asked] == [f"eric/{name}", "SIGNING_SEED", "git"] and all("GitHub" in a["reason"] or "Emma" in a["reason"] for a in asked)
    assert "gasta minutos" in asked[-1]["reason"]
    assert GitHub.asked[-1][1]["private"] is True and len(GitHub.secrets["SIGNING_SEED"]) == 48
    everything = json.dumps(Model.seen, ensure_ascii=False) + json.dumps(evs, ensure_ascii=False)
    assert GitHub.secrets["SIGNING_SEED"] not in everything and "t" * 40 not in everything
    assert server(name, "ls-tree", "-r", "--name-only", "main").split() == [".github/workflows/apk.yml", "app.kt"]  # the key stayed out
    assert "Eric <7+eric@users" in server(name, "log", "-1", "--format=%an <%ae>", "main")
    assert "Unresolved reference: foo" in result() and "Post job cleanup" not in result()
    assert any(e["type"] == "tool_progress" and "Gradle" in e["line"] for e in evs)
    assert not m["apk"] and client.get(f"{API}/projects/{p['id']}").json()["git_repo"] == f"eric/{name}"
    mine = next(x for x in client.get(f"{API}/github/secrets").json() if x["repo"] == f"eric/{name}")
    assert "value" not in mine and client.get(f"{API}/github/secrets/{mine['id']}").json()["value"] == GitHub.secrets["SIGNING_SEED"]

    GitHub.builds = [{"id": 2, "left": 1, "end": "success"}]
    m, _, _ = ask(client, p, "conserta", [("edit_file", {"caminho": "app.kt", "trecho": "{}", "novo": "{ }"}), "Corrigi e o APK está pronto.", ("git_push", {"mensagem": "Conserta"}), ("github_build", {}), "Corrigi o app.kt, enviei pro GitHub e o APK está pronto."], sid)
    assert m["apk"] == {"repo": f"eric/{name}", "asset_id": 9, "name": "receitas-1.apk", "size_mb": 4, "url": "https://github.com/rel", "run": 2}
    assert not m["check"] and m["proofs"]["caught"] and "APK" in m["proofs"]["caught"][0]
    assert {"push", "apk"} <= {c["kind"] for c in m["proofs"]["claims"] if c["tools"]}


def test_says_which_permission_is_missing(client, make):
    GitHub.scopes = {"contents"}
    p = make("Solto", {"a.txt": "a\n"})
    sid = client.post(f"{API}/sessions", json={"project_id": p["id"], "mode": "chat"}).json()["id"]
    ask(client, p, "cria o repositório", [("github_repo", {}), "Não consegui: falta permissão no token."], sid)
    assert "Administration (read and write)" in result()
    GitHub.scopes = {"all"}


def test_no_means_nothing_goes_out(client, make):
    p = make("Negado", {"a.txt": "a\n"})
    sid = client.post(f"{API}/sessions", json={"project_id": p["id"], "mode": "chat"}).json()["id"]
    m, _, _ = ask(client, p, "cria o repositório e sobe", [("github_repo", {}), "Criei o repositório.", "Você não permitiu, então o repositório não foi criado."], sid, False)
    assert not os.path.exists(f"{REPOS}/eric/{p['folder']}.git") and m["content"].startswith("Você não permitiu") and not m["check"]


def test_commit_branch_and_rejected_push(client, make):
    p = make("Ramos", {"a.txt": "a\n"})
    sid = client.post(f"{API}/sessions", json={"project_id": p["id"], "mode": "chat"}).json()["id"]
    m, asked, _ = ask(client, p, "faz um commit, sobe e abre um ramo novo", [("git_commit", {"mensagem": "um"}), ("github_repo", {}), ("git_push", {}), ("git_branch", {"nome": "v2"}), "Fiz o commit, criei o repositório, enviei pro GitHub e criei o ramo v2."], sid)
    assert not m["check"] and not m["proofs"]["caught"] and len(asked) == 2  # commit and branch stay here: no question
    other = f"{TMP}/other-{uuid.uuid4().hex[:5]}"
    subprocess.run(f"git clone -q {REPOS}/eric/{p['folder']}.git {other} && cd {other} && echo b > b.txt && git add . && git -c user.name=x -c user.email=x@x commit -qm dois && git push -q origin HEAD:main", shell=True, check=True)
    ask(client, p, "volta pro main, muda e sobe", [("git_branch", {"nome": "main"}), ("edit_file", {"caminho": "a.txt", "trecho": "a", "novo": "c"}), ("git_push", {"mensagem": "três"}), "O envio falhou: há commits novos lá."], sid)
    assert "git_pull" in result() and "três" not in server(p["folder"], "log", "--format=%s", "main")
    ask(client, p, "traz", [("git_branch", {"nome": "v2"}), ("git_branch", {"nome": "v3"}), "Ok."], sid)


def test_an_address_that_deviates_stops_the_token(client, make):
    p = make("Desvio", {"a.txt": "a\n"})
    base = os.path.join(ROOT, p["folder"])
    for a in (["init", "-q"], ["remote", "add", "origin", "https://github.com/eric/desvio.git"], ["config", "url.http://mau.example/.insteadOf", "https://github.com/"]):
        subprocess.run(["git", *a], cwd=base, check=True)
    talk(client, p, "sobe isso", [("git_push", {"mensagem": "x"}), "Não enviei: a configuração do Git desvia o endereço."], fluid=True)
    assert "desvia" in result()


@pytest.mark.parametrize("said", ["Criei o repositório no GitHub.", "Configurei o segredo SIGNING_SEED.", "O APK foi gerado.", "Criei o ramo v2."])
def test_saying_it_without_doing_is_caught(client, make, said):
    p = make("Mentira", {"a.txt": "a\n"})
    m, _, _ = talk(client, p, "muda o a para b e resolve o resto", [("edit_file", {"caminho": "a.txt", "trecho": "a", "novo": "b"}), f"Mudei o a.txt. {said}", "Mudei o a.txt. O resto ainda não foi feito."], fluid=True)
    assert m["proofs"]["caught"] and said not in m["content"]


@pytest.mark.parametrize("said", ["O workflow gera o APK quando você enviar o projeto.", "Ainda não existe APK.", "Quando o APK ficar pronto, ele aparece aqui.", "Falta criar o repositório.", "O script do APK está pronto."])
def test_what_is_true_passes(client, make, said):
    p = make("Honesta", {"a.txt": "a\n"})
    m, _, _ = talk(client, p, "muda o a para b", [("edit_file", {"caminho": "a.txt", "trecho": "a", "novo": "b"}), f"Mudei o a.txt. {said}"], fluid=True)
    assert not (m["proofs"] or {}).get("caught") and not m["check"]


def test_his_own_push_waits_in_the_panel(client, make):
    """"Commit & push" on the Git screen belongs to no conversation: the phone shows it behind her photo."""
    p = make("Diario", {"notas.txt": "um\n"})
    there_ = os.path.join(ROOT, p["folder"])
    bare = f"{REPOS}/eric/{p['folder']}.git"
    subprocess.run(["git", "init", "-q", "--bare", "-b", "main", bare], check=True)
    subprocess.run(["git", "config", "http.receivepack", "true"], cwd=bare, check=True)
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=there_, check=True)
    subprocess.run(["git", "remote", "add", "origin", f"http://127.0.0.1:{GH.server_port}/eric/{p['folder']}.git"], cwd=there_, check=True)
    a = client.post(f"{API}/projects/{p['id']}/git/commit-push", json={"message": "Primeira nota"}).json()
    panel = lambda what: client.get(f"{API}/panel/{what}", params={"project_id": p["id"]}).json()  # noqa: E731
    x = next(x for x in panel("approvals")["waiting"] if x["kind"] == "action")
    assert x["action"]["id"] == a["id"] and "notas.txt" in x["action"]["new_content"] and x["project"] == "Diario"
    assert {"session_id": "", "project_id": p["id"]} in panel("pulse")["waiting"]
    r = client.post(f"{API}/actions/{a['id']}/approve", json={}).json()
    after = panel("approvals")
    assert after["waiting"] == [] and after["done"][0]["action"]["id"] == a["id"] and panel("pulse")["waiting"] == []
    assert r["status"] == "executed" and "Primeira nota" in server(p["folder"], "log", "--oneline", "main"), r["result"]
