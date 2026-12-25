"""Every call to Sarvam. Nothing else in the app imports the SDK."""

import base64
import logging
import os
import time
from collections.abc import Callable
from functools import lru_cache

import httpx
from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError

log = logging.getLogger("rebound.sarvam")

TTS_MODEL = "bulbul:v4-flash"
VOICES = {
    "mr-IN": "rupali_mr_stories",
    "hi-IN": "shubh_hi_stories_dramatic",
    "en-IN": "ishita_en_stories",
}

POLL_SECONDS = 2
SCAN_TIMEOUT = 10 * 60
FINISHED = {"completed", "partially_completed", "failed", "rejected"}


class SarvamError(Exception):
    """Carries a message that is safe to show to a reader."""

    def __init__(self, message: str, paused: bool = False):
        super().__init__(message)
        self.message = message
        self.paused = paused  # Out of credits or rate limited.


def has_key() -> bool:
    return bool(os.getenv("SARVAM_API_KEY"))


@lru_cache
def _client() -> SarvamAI:
    return SarvamAI(api_subscription_key=os.environ["SARVAM_API_KEY"], timeout=60)


def _friendly(error: Exception, action: str) -> SarvamError:
    # Log the status only: the full error can hold headers and book text.
    status = getattr(error, "status_code", None)
    log.warning("%s failed: %s, status %s", action, type(error).__name__, status)
    if status in (402, 429):
        return SarvamError(f"{action} is paused for now because the usage limit was reached. Please try later.", True)
    if status in (401, 403):
        return SarvamError(f"{action} is not available: the server's Sarvam key was not accepted.")
    return SarvamError(f"{action} did not work this time. Please try again.")


def start_scan(data: bytes, filename: str, mime: str, language: str, key: str) -> str:
    try:
        job = _client().doc_ai.parse(
            file=[(filename, data, mime)],
            language=language,
            output_format="json",
            content_type="printed",
            auto_orient=True,
            idempotency_key=key,
        )
    except (ApiError, httpx.HTTPError) as error:
        raise _friendly(error, "Scanning") from None
    return job.job_id


def finish_scan(job_id: str, on_progress: Callable[[int], None]) -> tuple[list[dict], bool]:
    """Wait for a scan, reporting pages done so far.

    Returns its raw pages and whether any page was missed.
    """
    deadline = time.monotonic() + SCAN_TIMEOUT
    failures = 0
    while True:
        try:
            result = check_scan(job_id, on_progress)
            failures = 0
        except (ApiError, httpx.HTTPError) as error:
            failures += 1
            if failures >= 5:
                raise _friendly(error, "Scanning") from None
            result = None
        if result:
            return result
        if time.monotonic() > deadline:
            raise SarvamError("The scan is taking too long. Please try again with fewer pages.")
        time.sleep(POLL_SECONDS)


def check_scan(job_id: str, on_progress: Callable[[int], None] = lambda _: None) -> tuple[list[dict], bool] | None:
    """Look once. Returns None while the scan is still running."""
    job = _client().doc_ai.get_status(job_id)
    on_progress(job.usage.pages_processed or 0)
    if job.status not in FINISHED:
        return None
    if job.status in ("failed", "rejected"):
        log.warning("Scan job %s ended as %s", job_id, job.status)
        raise SarvamError("This file could not be read. Try a clearer photo or fewer pages.")

    results = _client().doc_ai.get_results(job_id)
    pages = [
        {"number": page.page_num or index, "blocks": [block.model_dump() for block in page.blocks or []]}
        for document in results.documents
        for index, page in enumerate(document.pages or [], start=1)
    ]
    return pages, job.status == "partially_completed"


def scan_status(job_id: str) -> tuple[list[dict], bool] | None:
    """check_scan for a web request: errors become reader messages."""
    try:
        return check_scan(job_id)
    except (ApiError, httpx.HTTPError) as error:
        raise _friendly(error, "Scanning") from None


def speak(text: str, language: str) -> bytes:
    """Return one MP3 clip."""
    try:
        response = _client().text_to_speech.convert(
            text=text,
            language_code=language,
            model=TTS_MODEL,
            speaker=VOICES[language],
            output_audio_codec="mp3",
        )
    except (ApiError, httpx.HTTPError) as error:
        raise _friendly(error, "Narration") from None
    audio = b"".join(base64.b64decode(part) for part in response.audios)
    if not audio:
        raise SarvamError("Narration did not work this time. Please try again.")
    return audio
