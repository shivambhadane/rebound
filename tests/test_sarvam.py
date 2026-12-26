"""Run the real SDK against a pretend server, to check what is sent and read."""

import base64
import json

import httpx
import pytest
from sarvamai import SarvamAI

import sarvam


@pytest.fixture
def server(monkeypatch):
    seen, replies = [], {}

    def handle(request):
        seen.append(request)
        status, body = replies[request.url.path.rsplit("/", 1)[-1]]
        return httpx.Response(status, json=body)

    client = SarvamAI(api_subscription_key="test", httpx_client=httpx.Client(transport=httpx.MockTransport(handle)))
    monkeypatch.setattr(sarvam, "_client", lambda: client)
    return seen, replies


def job(status):
    return {"job_id": "j", "status": status, "usage": {"pages_total": 1, "pages_processed": 1},
            "created_at": "", "updated_at": ""}


def test_scan(server):
    seen, replies = server
    replies["parse"] = 200, {"job_id": "j", "status": "pending", "run_id": "r"}
    replies["status"] = 200, job("partially_completed")
    replies["results"] = 200, {
        "type": "digitise", "job_id": "j", "status": "partially_completed", "usage": {},
        "documents": [{"pages": [{"page_num": 1, "blocks": [
            {"block_id": "b", "text": "नमस्कार.", "layout_tag": "paragraph", "reading_order": 1},
        ]}]}],
    }
    assert sarvam.start_scan(b"%PDF-", "book.pdf", "application/pdf", "mr-IN", "book-id") == "j"
    pages = sarvam.scan_status("j")

    assert seen[0].headers["idempotency-key"] == "book-id"
    sent = seen[0].read()
    assert b"mr-IN" in sent and b"%PDF-" in sent
    assert pages[0]["number"] == 1 and pages[0]["blocks"][0]["text"] == "नमस्कार."


def test_failed_scan_gives_advice(server):
    server[1]["status"] = 200, job("failed")
    with pytest.raises(sarvam.SarvamError, match="clearer copy"):
        sarvam.scan_status("j")


def test_running_scan_is_not_an_error(server):
    server[1]["status"] = 200, job("running")
    assert sarvam.scan_status("j") is None


def test_speech(server):
    seen, replies = server
    replies["text-to-speech"] = 200, {"request_id": "r", "audios": [base64.b64encode(b"mp3").decode()]}
    assert sarvam.speak("नमस्कार.", "mr-IN") == b"mp3"
    sent = json.loads(seen[0].read())
    assert sent["model"] == "bulbul:v4-flash"
    assert sent["speaker"] == "rupali_mr_stories"
    assert sent["output_audio_codec"] == "mp3"


def test_no_credit_is_explained_without_raw_errors(server):
    server[1]["text-to-speech"] = 402, {"error": {"message": "secret detail"}}
    with pytest.raises(sarvam.SarvamError) as caught:
        sarvam.speak("hi", "en-IN")
    assert caught.value.paused and "secret" not in caught.value.message


@pytest.mark.parametrize("code, says", [("rate_limit_exceeded_error", "in a minute"), ("insufficient_quota_error", "usage limit")])
def test_busy_and_out_of_credit_are_told_apart(server, code, says):
    server[1]["text-to-speech"] = 429, {"error": {"message": "secret detail", "code": code, "request_id": "r"}}
    with pytest.raises(sarvam.SarvamError, match=says):
        sarvam.speak("hi", "en-IN")
