"""Daily limits on paid calls. Only counts are kept: no names, addresses or book text.

A public server counts in Upstash Redis, because each request may reach a new copy of the app. Without it, or when it
does not answer, a public server makes no paid calls. A laptop counts in memory, and only the daily total applies.
"""

import hashlib
import hmac
import logging
import os
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

import httpx

log = logging.getLogger("rebound.limits")

INDIA = timezone(timedelta(hours=5, minutes=30))
TWO_DAYS = 2 * 24 * 60 * 60
# For each reader, each day.
# Pages, letters, questions, letters, seconds, choices.
VISITOR = {"scan": 6, "speech": 15_000, "help": 200, "translate": 10_000, "listen": 600, "choose": 400}
# What one of each costs, in thousandths of a rupee, before GST.
PRICE = {"scan": 500, "speech": 2, "help": 60, "translate": 2, "listen": 9, "choose": 15}
DAY_RUPEES = 100  # For everyone together.
READERS_SHARE = 0.6  # Readers stop here, so there is always something left for judges.
JUDGE_TIMES = 3  # A judge may use this many times a reader's limit.
REACHED = {
    "scan": "You have reached today's limit for reading scanned pages. Pages with real text still open.",
    "speech": "You have reached today's limit for new narration. Lines you have already heard still play.",
    "help": "You have reached today's limit for new questions. Answers you already have are saved.",
    "listen": "You have reached today's limit for speaking to the book. You can still type a question.",
    "choose": "You have reached today's limit for this. Reading and listening still work.",
    "translate": "You have reached today's limit for translation. Explanations still work.",
}
PAUSED = "This is paused for now, to keep costs safe. The sample story and anything you have already opened still work."


class LimitReached(Exception):
    """Carries a message that is safe to show to a reader."""


def is_public() -> bool:
    return bool(os.getenv("VERCEL")) or os.getenv("REBOUND_PUBLIC") == "1"


def _store() -> tuple[str, str] | None:
    """The names Vercel's Upstash integration uses, or Upstash's own."""
    for url, token in (("KV_REST_API_URL", "KV_REST_API_TOKEN"), ("UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN")):
        if os.getenv(url) and os.getenv(token):
            return os.environ[url].rstrip("/"), os.environ[token]
    return None


_memory: dict[str, int] = {}


def _count(changes: dict[str, int]) -> tuple[bool, list[int]]:
    """Add to every counter in one step. Returns whether the off switch is on, and the new totals."""
    store = _store()
    if not store:
        if is_public():
            log.error("Paid calls are off: no counter is set up")
            raise LimitReached(PAUSED)
        for key, by in changes.items():
            _memory[key] = _memory.get(key, 0) + by
        return False, [_memory[key] for key in changes]
    url, token = store
    commands = [["GET", "rebound:off"]]
    for key, by in changes.items():
        commands += [["INCRBY", key, by], ["EXPIRE", key, TWO_DAYS]]
    try:
        reply = httpx.post(f"{url}/multi-exec", headers={"Authorization": f"Bearer {token}"}, json=commands, timeout=5)
        reply.raise_for_status()
        results = [part["result"] for part in reply.json()]
        return results[0] not in (None, "", "0"), [int(total) for total in results[1::2]]
    except (httpx.HTTPError, KeyError, TypeError, ValueError, IndexError) as error:
        log.error("Paid calls are off: the counter did not answer (%s)", type(error).__name__)
        raise LimitReached(PAUSED) from None


def visitor_code(visitor: str, day: str) -> str:
    """Tells visitors apart for one day, without keeping who they are."""
    secret = os.getenv("SARVAM_API_KEY", "").encode()
    return hmac.new(secret, f"{day} {visitor}".encode(), hashlib.sha256).hexdigest()[:16]


@contextmanager
def spend(kind: str, amount: int, visitor: str, judge: bool | None = None):
    """Allow a paid call, or raise LimitReached. A call that fails is given back.

    judge is None while sign-in is off: then nobody can be told apart as a judge, so nothing is held back for them.
    """
    if os.getenv("REBOUND_PAID", "").lower() == "off":
        raise LimitReached(PAUSED)
    day = f"{datetime.now(INDIA):%Y-%m-%d}"
    changes = {f"rebound:{day}:all": amount * PRICE[kind]}
    if is_public():
        changes[f"rebound:{day}:{kind}:{visitor_code(visitor, day)}"] = amount

    def give_back() -> None:
        try:
            _count({key: -by for key, by in changes.items()})
        except LimitReached:
            pass  # Counting too much is safer than too little.

    off, totals = _count(changes)
    message = ""
    most = float(os.getenv("REBOUND_DAY_RUPEES") or DAY_RUPEES) * 1000
    if is_public() and judge is False:
        most *= READERS_SHARE
    if off or totals[0] > most:
        message = PAUSED
    elif len(totals) > 1 and totals[1] > VISITOR[kind] * (JUDGE_TIMES if judge else 1):
        message = REACHED[kind]
    if message:
        give_back()
        raise LimitReached(message)
    try:
        yield
    except Exception:
        give_back()
        raise
