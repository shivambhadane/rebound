"""Who may use paid features: judges with a private link, and readers signed in with Google.

Nothing is stored here. A signed cookie holds a scrambled ID, never a name or an email address. Reading text
PDFs and hearing the sample story need no sign-in, and neither does a server that is not public.

On hold: sign-in stays off until GOOGLE_CLIENT_ID or JUDGE_CODE is set. Until then everyone may use everything, and
visitors are told apart by address.
"""

import hashlib
import hmac
import logging
import os
import secrets
import time
from typing import NamedTuple

from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token

import limits

log = logging.getLogger("rebound.access")

COOKIE = "rebound"
LASTS = 14 * 24 * 60 * 60
MIN_CODE = 16  # A shorter judge code could be guessed, so it is ignored.


class Visitor(NamedTuple):
    kind: str  # "judge" or "google"
    code: str


def google_client() -> str:
    return os.getenv("GOOGLE_CLIENT_ID", "").strip()


def judge_code() -> str:
    code = os.getenv("JUDGE_CODE", "").strip()
    return code if len(code) >= MIN_CODE else ""


def is_on() -> bool:
    return limits.is_public() and bool(google_client() or judge_code())


def _sign(message: str) -> str:
    # Made from the Sarvam key, so there is no second secret to look after. Changing the key signs everyone out.
    secret = hashlib.sha256(b"rebound cookie " + os.environ["SARVAM_API_KEY"].encode()).digest()
    return hmac.new(secret, message.encode(), hashlib.sha256).hexdigest()


def _signature(kind: str, code: str, until: str) -> str:
    # A new judge code ends every visit that began with the old one.
    return _sign(f"{kind}.{code}.{until}.{judge_code() if kind == 'judge' else google_client()}")


def ticket(visitor: Visitor) -> str:
    until = str(int(time.time()) + LASTS)
    return ".".join((*visitor, until, _signature(*visitor, until)))


def read(cookie: str | None) -> Visitor | None:
    try:
        kind, code, until, signature = (cookie or "").split(".")
        good = hmac.compare_digest(signature.encode(), _signature(kind, code, until).encode())
        allowed = {"judge": judge_code(), "google": google_client()}.get(kind)
        return Visitor(kind, code) if good and allowed and int(until) > time.time() else None
    except (ValueError, KeyError):
        return None


def as_judge(code: str) -> Visitor | None:
    known = judge_code()
    if not known or not hmac.compare_digest(code.strip().encode(), known.encode()):
        return None
    # Each judge gets their own limits.
    return Visitor("judge", secrets.token_hex(8))


def as_google(credential: str) -> Visitor | None:
    """Check Google's signed answer. Raises ConnectionError when Google cannot be reached."""
    if not google_client():
        return None
    try:
        person = id_token.verify_oauth2_token(credential, GoogleRequest(), google_client(), clock_skew_in_seconds=10)
        return Visitor("google", _sign(f"google {person['sub']}")[:16])
    except (ValueError, KeyError):
        return None
    except GoogleAuthError as error:
        log.warning("Google sign-in could not be checked: %s", type(error).__name__)
        raise ConnectionError from None
