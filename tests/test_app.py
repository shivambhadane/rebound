import io
import json
import time
from concurrent.futures import ThreadPoolExecutor

import pypdfium2 as pdfium
import pytest
from fastapi.testclient import TestClient
from PIL import Image

import app as rebound
import sarvam


def png():
    out = io.BytesIO()
    Image.new("RGB", (40, 60), "white").save(out, "PNG")
    return out.getvalue()


def pdf(pages):
    out, document = io.BytesIO(), pdfium.PdfDocument.new()
    for _ in range(pages):
        document.new_page(300, 400)
    document.save(out)
    return out.getvalue()


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(rebound, "DATA", tmp_path)
    monkeypatch.setenv("SARVAM_API_KEY", "test")
    monkeypatch.setattr(sarvam, "start_scan", lambda *a: "job")
    monkeypatch.setattr(sarvam, "finish_scan", lambda job, report: ([
        {"number": 1, "blocks": [{"text": "The Fox", "layout_tag": "headline"}, {"text": "It ran. It hid."}]},
    ], False))
    with TestClient(rebound.app) as client:
        yield client


def add(client, data, name="book.png", language="en-IN"):
    return client.post("/api/books", files={"file": (name, data)}, data={"language": language})


def add_ready(client, data=None):
    book_id = add(client, data or png()).json()["id"]
    for _ in range(100):
        book = client.get(f"/api/books/{book_id}").json()
        if book["status"] != "scanning":
            return book
        time.sleep(0.02)
    raise AssertionError("scan never finished")


def test_scan_becomes_a_clean_book(client):
    book = add_ready(client)
    assert (book["status"], book["title"], book["language"]) == ("ready", "The Fox", "en-IN")
    assert book["pages"][0]["paragraphs"][1] == {"kind": "paragraph", "sentences": ["It ran.", "It hid."]}
    assert "job_id" not in book


@pytest.mark.parametrize("data, language, status, words", [
    (b"", "en-IN", 400, "empty"),
    (b"GIF89a", "en-IN", 415, "PDF, JPG and PNG"),
    (b"%PDF-1.4 broken", "en-IN", 400, "could not be opened"),
    (b"\x89PNG\r\n\x1a\n" + bytes(20 * 1024 * 1024), "en-IN", 413, "20 MB"),
    (b"\x89PNG\r\n\x1a\n" + bytes(21 * 1024 * 1024), "en-IN", 413, "20 MB"),
    (pdf(21), "en-IN", 400, "21 pages"),
    (png(), "fr-FR", 400, "Marathi, Hindi or English"),
])
def test_unsuitable_files_get_a_clear_message(client, tmp_path, data, language, status, words):
    response = add(client, data, language=language)
    assert response.status_code == status and words in response.json()["message"]
    assert not list(tmp_path.iterdir())


def test_missing_file_and_missing_key(client, monkeypatch):
    assert client.post("/api/books", data={"language": "en-IN"}).status_code == 400
    monkeypatch.delenv("SARVAM_API_KEY")
    assert add(client, png()).status_code == 503


def test_failed_and_empty_scans_say_what_to_try(client, monkeypatch):
    monkeypatch.setattr(sarvam, "finish_scan", lambda *a: ([{"number": 1, "blocks": []}], False))
    book = add_ready(client)
    assert book["status"] == "failed" and "straighter photo" in book["message"]


def test_audio_is_paid_for_once(client, monkeypatch):
    calls = []

    def speak(words, language):
        calls.append(words)
        time.sleep(0.05)
        return b"mp3"

    monkeypatch.setattr(sarvam, "speak", speak)
    url = f"/api/books/{add_ready(client)['id']}/audio/1/1/0"
    with ThreadPoolExecutor(4) as pool:
        replies = list(pool.map(lambda _: client.get(url), range(4)))
    assert all(r.content == b"mp3" and r.headers["content-type"] == "audio/mpeg" for r in replies)
    assert calls == ["It ran."]


def test_audio_failure_keeps_the_book_and_can_be_retried(client, monkeypatch):
    def fail(*_):
        raise sarvam.SarvamError("Paused.", paused=True)

    monkeypatch.setattr(sarvam, "speak", fail)
    url = f"/api/books/{add_ready(client)['id']}/audio/1/1/0"
    assert client.get(url).status_code == 429
    monkeypatch.setattr(sarvam, "speak", lambda *_: b"mp3")
    assert client.get(url).content == b"mp3"


def test_unknown_things_are_not_found(client):
    book = add_ready(client)["id"]
    for path in ("audio/9/0/0", "audio/1/9/0", "audio/1/-1/0", "audio/1/1/9"):
        assert client.get(f"/api/books/{book}/{path}").status_code == 404
    assert client.get("/api/books/00000000-0000-0000-0000-000000000000").status_code == 404
    assert client.get("/api/books/not-a-book").status_code == 422


def test_original_page_is_an_image(client):
    book = add_ready(client, pdf(2))["id"]
    page = client.get(f"/api/books/{book}/original?page=2")
    assert page.headers["content-type"] == "image/jpeg"
    assert Image.open(io.BytesIO(page.content)).size == (1200, 1600)
    assert client.get(f"/api/books/{book}/original?page=3").status_code == 404
    assert client.get(f"/api/books/{book}/original").content.startswith(b"%PDF-")


def test_interrupted_scan_resumes_without_a_new_job(tmp_path, monkeypatch):
    monkeypatch.setattr(rebound, "DATA", tmp_path)
    monkeypatch.setattr(sarvam, "start_scan", lambda *a: pytest.fail("paid twice"))
    monkeypatch.setattr(sarvam, "finish_scan", lambda *a: ([{"number": 1, "blocks": [{"text": "Hi."}]}], False))
    book = {"id": "00000000-0000-4000-8000-000000000000", "title": "t", "language": "en-IN", "type": "png",
            "page_count": 1, "pages_done": 0, "status": "scanning", "pages": [], "job_id": "job"}
    rebound.save_book(book)
    with TestClient(rebound.app):
        time.sleep(0.3)
    assert json.loads((tmp_path / book["id"] / "book.json").read_text())["status"] == "ready"
