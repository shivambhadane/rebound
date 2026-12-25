import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image

import app as rebound
import sarvam


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test")
    return TestClient(rebound.app)


def picture():
    out = io.BytesIO()
    Image.new("RGB", (40, 60), "white").save(out, "JPEG")
    return out.getvalue()


def send(client, *pictures, language="hi-IN"):
    files = [("page", ("p.jpg", data)) for data in pictures]
    return client.post("/api/pages", files=files, data={"language": language})


def test_browser_text_is_cleaned(client):
    pages = [{"number": n, "blocks": [{"text": "My Book"}, {"text": f"See (p. {n}4). Done."}]} for n in (1, 2)]
    result = client.post("/api/text", json={"pages": pages}).json()["pages"]
    assert result[0]["paragraphs"] == [{"kind": "paragraph", "sentences": ["See (p. 14).", "Done."]}]


def test_pictures_become_one_job_and_repeat_requests_share_a_key(client, monkeypatch):
    calls = []
    monkeypatch.setattr(sarvam, "start_scan", lambda *a: calls.append(a) or "20261225_abc")
    assert send(client, picture(), picture()).json() == {"job_id": "20261225_abc"}
    send(client, picture(), picture())
    assert calls[0][0].startswith(b"%PDF-") and calls[0][4] == calls[1][4]


def test_unsuitable_pictures_never_reach_sarvam(client, monkeypatch):
    monkeypatch.setattr(sarvam, "start_scan", lambda *a: pytest.fail("paid for a bad request"))
    assert send(client, b"nope").status_code == 415
    assert send(client, b"\xff\xd8\xffbroken").status_code == 415
    assert send(client, picture(), language="fr-FR").status_code == 400
    assert send(client, b"\xff\xd8\xff" + bytes(5 * 1024 * 1024)).status_code == 413
    assert send(client, *[picture()] * 4).status_code == 400
    assert client.get("/api/pages/a..b").status_code == 422


def test_job_status(client, monkeypatch):
    monkeypatch.setattr(sarvam, "scan_status", lambda _: None)
    assert client.get("/api/pages/abc").json() == {"status": "working"}
    monkeypatch.setattr(sarvam, "scan_status", lambda _: [{"number": 1, "blocks": [{"text": "Hi."}]}])
    assert client.get("/api/pages/abc").json()["pages"][0]["paragraphs"][0]["sentences"] == ["Hi."]

    def fail(_):
        raise sarvam.Unreadable("Try a clearer copy.")

    def drop(_):
        raise sarvam.SarvamError("Please try again.")

    # A scan that is paid for is not given up when one look at it fails.
    monkeypatch.setattr(sarvam, "scan_status", drop)
    assert client.get("/api/pages/abc").status_code == 502
    monkeypatch.setattr(sarvam, "scan_status", fail)
    assert client.get("/api/pages/abc").json() == {"status": "failed", "message": "Try a clearer copy."}


def test_speech_is_one_clip(client, monkeypatch):
    monkeypatch.setattr(sarvam, "speak", lambda words, language: f"{words}|{language}".encode())
    reply = client.post("/api/speech", json={"text": "It ran.", "language": "en-IN"})
    assert reply.content == b"It ran.|en-IN" and reply.headers["content-type"] == "audio/mpeg"


@pytest.mark.parametrize("body, status", [
    ({"text": "It ran.", "language": "fr-FR"}, 400),
    ({"text": "...", "language": "en-IN"}, 400),
    ({"text": "a" * 601, "language": "en-IN"}, 422),
    ({"language": "en-IN"}, 422),
])
def test_unsuitable_speech_never_reaches_sarvam(client, monkeypatch, body, status):
    monkeypatch.setattr(sarvam, "speak", lambda *_: pytest.fail("paid for a bad request"))
    reply = client.post("/api/speech", json=body)
    assert reply.status_code == status and "aaa" not in reply.text and reply.json()["message"]


def test_paused_or_missing_key_is_explained(client, monkeypatch):
    def fail(*_):
        raise sarvam.SarvamError("Paused.", paused=True)

    monkeypatch.setattr(sarvam, "speak", fail)
    body = {"text": "It ran.", "language": "en-IN"}
    assert client.post("/api/speech", json=body).status_code == 429
    monkeypatch.delenv("SARVAM_API_KEY")
    assert client.post("/api/speech", json=body).status_code == 503
    assert send(client, picture()).status_code == 503


def test_the_server_keeps_no_books(client, tmp_path):
    before = {path for path in rebound.ROOT.glob("*")}
    assert client.get("/api/books/00000000-0000-0000-0000-000000000000").status_code == 404
    client.post("/api/text", json={"pages": [{"number": 1, "blocks": [{"text": "Hi."}]}]})
    assert {path for path in rebound.ROOT.glob("*")} == before
