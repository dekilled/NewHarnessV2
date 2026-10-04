"""Unit tests for the wake word decision (backend/wake.py); Vosk itself is not needed."""
import os

os.environ.setdefault("SQLITE_PATH", "/tmp/wake-test.db")
os.environ.setdefault("SECRETS_KEY", "test")

from wake import heard_wake  # noqa: E402


def r(*words):
    return {"result": [{"word": w, "conf": c} for w, c in words]}


def test_wake_phrases_heard():
    assert heard_wake(r(("oi", 1.0), ("ema", 0.9)))
    assert heard_wake(r(("ei", 0.6), ("ema", 1.0), ("[unk]", 0.4)))
    assert heard_wake(r(("o", 0.9), ("oi", 0.9), ("ema", 0.9)))


def test_look_alikes_and_doubtful_ones_ignored():
    assert not heard_wake(r(("o", 1.0), ("tema", 1.0)))
    assert not heard_wake(r(("ema", 1.0)))  # her name alone
    assert not heard_wake(r(("ema", 1.0), ("oi", 1.0)))  # wrong order
    assert not heard_wake(r(("oi", 0.38), ("ema", 1.0)))  # unsure
    assert not heard_wake({"text": ""})
