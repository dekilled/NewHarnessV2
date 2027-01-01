"""What an answer costs, so a job has a limit (contract, phase 3: cost and tokens).

The provider's own count when it sends one; otherwise an estimate from the size of the texts. Prices, in
dollars per million tokens, are known for Claude; any other model counts as MIDDLE, on purpose not too low.
He sees no warning on the way: only when the limit he set is reached she stops and tells (routes_chat).
"""
import json
import re
from contextvars import ContextVar
from typing import Optional

PRICES = [  # (name, input, output, what a cached input costs of the input price)
    (r"haiku.*(?:5[-.]5)", 0.10, 0.50, 0.1), (r"haiku", 1, 5, 0.1),
    (r"fable.*5[-.]2|mythos.*5[-.]2", 8, 40, 0.025), (r"fable|mythos", 10, 50, 0.1),
    (r"opus.*5[-.][56]", 4, 20, 0.05), (r"opus", 5, 25, 0.1),
    (r"sonnet.*4", 3, 15, 0.1), (r"sonnet", 2, 10, 0.05),
]
MIDDLE = (2, 10, 0.25)
CHARS = 3.5  # per token, Portuguese and code


def price(model: str) -> tuple[float, float, float]:
    m = (model or "").lower()
    if "claude" in m:
        return next(((i, o, c) for rx, i, o, c in PRICES if re.search(rx, m)), MIDDLE)
    return MIDDLE


class Meter:
    def __init__(self):
        self.usd, self.tokens, self.guessed, self._before = 0.0, 0, False, 0

    def add(self, model: str, fresh: int, read: int, written: int, out: int):
        """Input never seen, read from the provider's cache and written to it; and what came out."""
        i, o, cached = price(model)
        self.usd += (fresh * i + read * i * cached + written * i * 1.25 + out * o) / 1_000_000
        self.tokens += fresh + read + written + out

    def guess(self, model: str, sent: int, out: int):
        """No count from the provider: by the characters. What was already sent in this answer counts as cached."""
        self.guessed = True
        again = min(self._before, sent)
        self._before = sent
        self.add(model, int((sent - again) / CHARS), int(again / CHARS), 0, int(out / CHARS))

    def out(self) -> dict:
        return {"usd": round(self.usd, 4), "tokens": self.tokens, "guessed": self.guessed}


METER: ContextVar[Optional[Meter]] = ContextVar("meter", default=None)


def size(messages: list, tools: Optional[list]) -> int:
    """Characters sent; a picture counts as its usual tokens, not as its base64."""
    n = len(json.dumps(tools, ensure_ascii=False)) if tools else 0
    for m in messages:
        c = m.get("content")
        for part in c if isinstance(c, list) else [c]:
            n += (5000 if part.get("type") == "image_url" else len(str(part.get("text") or ""))) if isinstance(part, dict) else len(part or "")
        n += sum(len(t["function"]["arguments"]) for t in m.get("tool_calls") or [])
    return n


def count(model: str, usage, messages: list, tools: Optional[list], wrote: int):
    """After a turn through the OpenAI-compatible way."""
    meter = METER.get()
    if not meter:
        return
    sent, got = getattr(usage, "prompt_tokens", 0) or 0, getattr(usage, "completion_tokens", 0) or 0
    if sent:
        read = min(sent, getattr(getattr(usage, "prompt_tokens_details", None), "cached_tokens", 0) or 0)
        meter.add(model, sent - read, read, 0, got)
    elif wrote:
        meter.guess(model, size(messages, tools), wrote)
