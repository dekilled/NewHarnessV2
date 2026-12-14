"""A pasted API key is cleaned (spaces, line breaks, invisible characters) and a refused key is
said in plain words (llm.clean_key, llm.refused)."""
import os
import sys

import httpx
from openai import APIStatusError

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from llm import clean_key, refused  # noqa: E402


def test_clean_key():
    assert clean_key(" vk-abc123\n") == "vk-abc123"
    assert clean_key("vk-abc​123 \r\n") == "vk-abc123"
    assert clean_key("") == "" and clean_key(None) == ""


def _err(status, body):
    req = httpx.Request("POST", "https://api.venice.ai/api/v1/chat/completions")
    return APIStatusError("x", response=httpx.Response(status, request=req), body=body)


def test_refused_in_plain_words():
    msg = refused(_err(402, {"x402Version": 2, "error": "Authentication required"}), "Venice")
    assert "aceitou a chave" in msg and "402: Authentication required" in msg and "saldo" in msg
    assert "recusou a chave (401: Invalid key)" in refused(_err(401, {"error": {"message": "Invalid key"}}), "OpenAI")
    assert refused(_err(500, {"error": "boom"}), "Venice") is None
    assert refused(ValueError("x"), "Venice") is None


def test_claude_style_calls_written_in_text():
    """Claude without native tools writes an invoke block: it is read as a call (tools.find_call)."""
    from tools import find_call, held_back
    names = {"read_file", "write_file"}
    inv, par, fc = "invoke", "parameter", "function_calls"
    t = (f'Vou ler o guia.\n<{fc}>\n<{inv} name="read_file">\n<{par} name="caminho">historia/guia.md</{par}>\n'
         f'</{inv}>\n</{fc}>\nresto')
    name, args, bad, b, e = find_call(t, names)
    assert name == "read_file" and args == {"caminho": "historia/guia.md"} and not bad
    assert t[:b] == "Vou ler o guia.\n" and t[e:] == "\nresto"
    ns = "x" + "y:"  # a namespace prefix on the tags, as some models write it
    t2 = (f'<{ns}{inv} name="write_file"><{ns}{par} name="caminho">a.md</{ns}{par}>'
          f'<{ns}{par} name="conteudo"># A\n\nlinha</{ns}{par}></{ns}{inv}>')
    name, args, _, _, _ = find_call(t2, names)
    assert name == "write_file" and args == {"caminho": "a.md", "conteudo": "# A\n\nlinha"}
    # While it streams, the opening tag is held back (never shown as text).
    assert held_back("Vou ler.\n<function_ca", 0) == len("Vou ler.\n")
