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
