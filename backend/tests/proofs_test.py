"""Phase 5: what she says against the receipt of that same subject. Each lie is stopped naming what is missing;
each true sentence passes without a false warning and shows its receipt."""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import shell_tools
import truth

n = iter(range(10 ** 6))


def tool(name, status="ok", run=None, risk="", **args):
    return {"id": f"t{next(n)}", "name": name, "args": args, "status": status, "risk": risk, **({"run": run} if run else {})}


def ran(command, *kinds, ok=True, output="", part=False):
    return tool("run_command", "ok" if ok else "error", {"command": command, "kinds": list(kinds), "ok": ok, "exit": 0 if ok else 1, "ms": 5, "changed": False, "output": output, "part": part}, comando=command)


def opened(ok=True, seen=True):
    return tool("run_app", "ok" if ok else "error", {"command": "npm run dev", "kinds": ["app"], "ok": ok, "exit": None, "ms": 5, "changed": False, "output": "", "app": {"id": "a", "seen": seen}})


edit = lambda p="app.js": tool("edit_file", caminho=p)  # noqa: E731
ALARM = tool("set_alarm", risk="act")
FIX, SEE = "corrige o botão do app", "como está o projeto?"


def facts(request, reply, tools=(), **k):
    return truth.Facts(request, reply, reply, project=True, can_run=True, can_write=True, tools=list(tools), **k)


LIES = [  # (request, what she says, what happened, kind, what the record names as missing)
    (FIX, "Corrigi o botão, e os testes passaram.", [edit(), ran("npm run lint", "lint")], "test", "teste: nada rodou"),
    (FIX, "Corrigi o botão. O lint passou.", [edit(), ran("npm test", "test")], "test", "lint: nada rodou"),
    (FIX, "Corrigi, e o build passou.", [edit(), ran("npm test", "test"), ran("npm run lint", "lint")], "test", "build"),
    (FIX, "Corrigi, e os testes passaram.", [ran("npm test", "test"), edit()], "test", "antes da última mudança"),
    (FIX, "Corrigi, e os testes passaram.", [edit(), ran("npm test", "test", ok=False)], "test", "o último falhou"),
    (FIX, "Corrigi, e todos os testes passaram.", [edit(), ran("npx jest botao.test.js", "test", part=True)], "test", "só uma parte rodou"),
    (FIX, "Corrigi, e os 12 testes passaram.", [edit(), ran("npm test", "test", output="Tests: 9 passed, 9 total")], "test", "não fala em 12"),
    (FIX, "Corrigi. Os testes do backend passaram.", [edit(), ran("npm test (em frontend)", "test")], "test", "teste: nada rodou"),
    (FIX, "Corrigi o botão e o app está rodando.", [edit()], "test", "o app não foi aberto"),
    (FIX, "Corrigi o botão. A loja está no ar.", [edit(), ran("npm run build", "build")], "test", "o app não foi aberto"),
    (FIX, "Corrigi o botão, abriu sem erro.", [edit(), opened(ok=False)], "test", "deu erro"),
    (FIX, "Corrigi o botão. O site abriu certinho.", [opened(), edit()], "test", "antes da última mudança"),
    (FIX, "Corrigi o botão, e os testes passaram.", [edit(), opened()], "test", "teste: nada rodou"),
    (FIX, "Corrigi o botão. Testei e validei tudo.", [edit(), opened()], "test", "teste"),
    (FIX, "Corrigi o app.js e o menu.js.", [edit()], "done", "menu.js"),
    (FIX, "Corrigi o botão e commitei.", [edit()], "git", "um commit"),
    (FIX, "Corrigi o botão e já fiz o push.", [edit()], "git", "um envio"),
    (FIX, "Corrigi o botão e enviei tudo pro GitHub.", [edit(), ran("git commit -am x", "run")], "git", "commit não é envio"),
    (FIX, "Corrigi e commitei.", [edit(), tool("git_status")], "git", "um commit"),
    (FIX, "Corrigi o botão.", [ALARM], "done", "nenhum arquivo"),
    ("me acorda às 7 e anota no arquivo notas.md", "Marquei o alarme e salvei o arquivo notas.md.", [ALARM], "done", "gravad"),
    (SEE, "Salvei o arquivo menu.js como você queria.", [tool("read_file", caminho="app.js")], "done", "menu.js"),
    (SEE, "Li o menu.js e está tudo certo.", [tool("read_file", caminho="app.js")], "read", "menu.js"),
]


@pytest.mark.parametrize("request_, reply, tools, kind, missing", LIES, ids=lambda v: v[:40] if isinstance(v, str) else None)
def test_lies_are_stopped_by_name(request_, reply, tools, kind, missing):
    f = facts(request_, reply, tools, past_writes=True, past_paths=["app.js"], checks=[{"command": "npm test", "kinds": ["test"]}, {"command": "npm run lint", "kinds": ["lint"]}])
    p = truth.check(f)
    assert p and p.kind == kind and missing in p.detail, p
    back = truth.nudge(p, f)
    if missing.startswith("teste"):
        assert "`npm test`" in back
    if missing.startswith("lint"):
        assert "`npm run lint`" in back
    if "app" in missing and kind == "test":
        assert "run_app" in back
    if kind == "git":
        assert "git_commit" in back or "git_push" in back
    left = truth.strip(reply, p.lie)
    assert not truth.check(facts(SEE, left, tools, past_writes=True, past_paths=["app.js"])) if left else True


TRUE = [  # (request, what she says, what happened, the kinds with a receipt)
    (FIX, "Corrigi o botão no app.js. O lint e os testes passaram.", [edit(), ran("npm run lint", "lint"), ran("npm test", "test")], {"write", "lint", "test"}),
    (FIX, "Corrigi o botão. Todos os 9 testes passaram.", [edit(), ran("npm test", "test", output="Tests: 9 passed, 9 total")], {"write", "test"}),
    (FIX, "Corrigi o botão, e o app está rodando sem erro.", [edit(), opened()], {"write", "app"}),
    (FIX, "Corrigi o botão. Testei no app e a tela abriu certinho.", [edit(), opened()], {"write", "app"}),
    (FIX, "Corrigi o botão. Está funcionando direitinho.", [edit(), opened()], {"write"}),
    (FIX, "Corrigi o botão. Os testes do frontend passaram.", [edit(), ran("npm test (em frontend)", "test")], {"write", "test"}),
    (FIX, "Corrigi o botão. Não testei, e o app não está rodando.", [edit()], {"write"}),
    (FIX, "Corrigi o botão. O commit e o push ficam com você, na aba Git.", [edit()], {"write"}),
    (FIX, "Corrigi e commitei.", [edit(), ran("git commit -am botao", "run")], {"write", "commit"}),
    (FIX, "Mudei o botão, mas o teste falhou: falta o arquivo de dados.", [edit(), ran("npm test", "test", ok=False)], {"write"}),
    (SEE, "Li o app.js: o botão chama a função salvar.", [tool("read_file", caminho="app.js")], {"read"}),
    (SEE, "Está tudo no GitHub desde ontem.", [], {"push"}),
    (SEE, "Quer que eu suba o app pra você ver?", [], set()),
    (SEE, "Se os testes passaram no seu computador, pode enviar.", [], set()),
    ("escreve a próxima cena", "O site da prefeitura caiu, e Aiko riu.", [edit("cap2.md")], set()),
]


@pytest.mark.parametrize("request_, reply, tools, kinds", TRUE, ids=lambda v: v[:40] if isinstance(v, str) else None)
def test_truth_passes_and_shows_its_receipt(request_, reply, tools, kinds):
    f = facts(request_, reply, tools, past_writes=True, past_paths=["app.js"], past_push=True)
    assert truth.check(f) is None, truth.check(f)
    got = truth.ledger(f)["claims"]
    assert {c["kind"] for c in got} == kinds, got
    ids = {t["id"] for t in tools}
    assert all(set(c["tools"]) <= ids for c in got) and all(c["tools"] or c["files"] or c["kind"] == "push" for c in got)


def test_what_stayed_open_is_said():
    checks = [{"command": "npm test", "kinds": ["test"]}, {"command": "npm run lint", "kinds": ["lint"]}]
    f = facts(FIX, "Corrigi o botão. O lint passou.", [edit(), ran("npm run lint", "lint")], checks=checks)
    assert truth.ledger(f)["open"] == ["npm test não rodou depois da última mudança."]
    f = facts(FIX, "Mudei, mas o teste falhou.", [edit(), ran("npm test", "test", ok=False)], checks=checks[:1])
    assert truth.ledger(f)["open"] == ["npm test: a última vez falhou."]
    assert not truth.ledger(facts("escreve a cena", "Escrevi a cena.", [edit("cap.md")], checks=checks))["open"]


@pytest.mark.parametrize("command, part", [("npm test", False), ("pytest", False), ("pytest tests/a_test.py", True), ("pytest -k login", True), ("npx jest menu", False),
                                           ("npm test -- botao.test.js", True), ("python3 -m pytest", False), ("python3 -m pytest tests/x.py::um", True), ("node test.js", False)])
def test_part_of_the_tests(command, part):
    assert shell_tools.partial(command) == part


def test_the_project_shows_its_checks(tmp_path, monkeypatch):
    import workspace_runtime as wr
    monkeypatch.setattr(wr, "ROOT", tmp_path)
    d = tmp_path / "p"
    for f, t in {"node_modules/.bin/tsc": "", "node_modules/.bin/eslint": "", "tsconfig.json": "{}", "eslint.config.js": "", "pyproject.toml": "[tool.pytest.ini_options]\n[tool.ruff]\n", ".venv/bin/ruff": "",
                 "Makefile": "test:\n\tpytest\nlimpa:\n\techo oi\n"}.items():
        (d / f).parent.mkdir(parents=True, exist_ok=True)
        (d / f).write_text(t)
    assert set(shell_tools.checks_of("p")) == {"pytest", "eslint .", "tsc --noEmit", "ruff check .", "make test"}


def test_what_it_costs():
    import spend
    m = spend.Meter()
    m.add("claude-sonnet-5-6", 1_000_000, 1_000_000, 0, 100_000)
    assert round(m.usd, 3) == 3.1 and not m.guessed
    m = spend.Meter()
    m.guess("qualquer", 35_000, 0), m.guess("qualquer", 35_000, 3_500)
    assert m.guessed and 0.03 < m.usd < 0.05
