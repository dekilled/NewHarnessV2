"""LUMNA OS shell tools (where="lumna"): the shell sends its action catalog with each message and runs
the calls itself. Unit tests, no backend needed."""
import os
import sys
from types import SimpleNamespace

import pytest

import tempfile  # noqa: E402

os.environ.setdefault("WORKSPACE_ROOT", tempfile.mkdtemp(prefix="lumna-tools-test-"))
for key, value in {"SQLITE_PATH": os.path.join(tempfile.mkdtemp(prefix="lumna-tools-db-"), "t.db"), "SECRETS_KEY": "test", "JWT_SECRET": "test", "MONGO_URL": "mongodb://127.0.0.1:1", "DB_NAME": "test",
                   "CORS_ORIGINS": "*", "FRONTEND_DIST": tempfile.gettempdir()}.items():
    os.environ.setdefault(key, value)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import quick  # noqa: E402
import tools  # noqa: E402
from routes_chat import ChatIn, LumnaToolDef  # noqa: E402


def defs():
    return [
        LumnaToolDef(name="lumna_apps_open", label="Abrir programa", description="Abre um programa instalado.",
                     params={"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"]},
                     risk="act", default="auto"),
        LumnaToolDef(name="lumna_power_shutdown", description="Desliga o computador.", risk="act", default="ask"),
        LumnaToolDef(name="lumna_shell_run", description="Roda um comando.", default="off"),
    ]


def test_catalog_becomes_client_tools():
    ts = tools.lumna_tools(defs())
    assert [t.where for t in ts] == ["lumna"] * 3
    assert ts[0].run is None and ts[0].params["required"] == ["name"]
    cfg = SimpleNamespace(permissions={"lumna_apps_open": "off"})
    # The shell owns the permission, not the server's settings.
    assert tools.permission(cfg, "lumna_apps_open", ts[0]) == "auto"
    assert tools.permission(cfg, "lumna_power_shutdown", ts[1]) == "ask"


def test_enabled_tools_swap_pc_for_lumna():
    cfg = SimpleNamespace(permissions={})
    plain = tools.enabled_tools(cfg, [])
    with_lumna = tools.enabled_tools(cfg, [], tools.lumna_tools(defs()))
    names = {t.name for t in with_lumna}
    assert {"lumna_apps_open", "lumna_power_shutdown"} <= names
    assert "lumna_shell_run" not in names  # off: not offered
    assert not any(t.where == "pc" for t in with_lumna)
    assert {t.name for t in plain if t.where not in ("pc",)} <= names
    assert "lumna_apps_open" in tools.system_prompt(with_lumna, native=True)


def test_names_are_checked():
    with pytest.raises(Exception):
        LumnaToolDef(name="pc_open", description="x")
    with pytest.raises(Exception):
        LumnaToolDef(name="lumna_Abre Tudo", description="x")
    body = ChatIn(content="oi", lumna_tools=[d.model_dump() for d in defs()])
    assert len(body.lumna_tools) == 3


def test_group_and_quick_commands():
    avail = {"lumna_apps_open", "lumna_audio_volume", "lumna_power_lock"}
    assert quick.match("abre o firefox", avail) == ("lumna_apps_open", {"name": "firefox"})
    assert quick.match("Abre as configurações pra mim Emma", avail | {"lumna_panel_open"}) == ("lumna_panel_open", {"panel": "configuracoes", "page": ""})
    assert quick.match("abre o spotify pra mim, por favor", avail) == ("lumna_apps_open", {"name": "spotify"})
    assert quick.match("volume 30", avail) == ("lumna_audio_volume", {"percent": 30})
    assert quick.match("bloqueia a tela", avail) == ("lumna_power_lock", {})

