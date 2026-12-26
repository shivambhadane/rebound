import pytest
from fastapi.testclient import TestClient
from google.auth.exceptions import TransportError

import access
import app as rebound
import limits
import sarvam

CODE = "a-long-judge-code"
LINE = {"text": "It ran.", "language": "en-IN"}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test")
    monkeypatch.setenv("REBOUND_PUBLIC", "1")
    monkeypatch.setenv("JUDGE_CODE", CODE)
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "client")
    monkeypatch.setattr(limits, "_count", lambda changes: (False, [0] * len(changes)))
    monkeypatch.setattr(sarvam, "speak", lambda *_: b"mp3")
    monkeypatch.setattr(access.id_token, "verify_oauth2_token", verify)
    return TestClient(rebound.app, base_url="https://testserver")


def verify(token, request, client_id, clock_skew_in_seconds):
    assert client_id == "client"
    if token == "offline":
        raise TransportError("no")
    if token != "good":
        raise ValueError("Wrong audience")
    return {"sub": "12345", "email": "asha@example.com", "name": "Asha"}


def test_paid_features_need_a_visitor_and_free_ones_do_not(client, monkeypatch):
    monkeypatch.setattr(sarvam, "speak", lambda *_: pytest.fail("paid without signing in"))
    reply = client.post("/api/speech", json=LINE)
    assert reply.status_code == 401 and "Sign in" in reply.json()["message"]
    pages = {"pages": [{"number": 1, "blocks": [{"text": "Hi."}]}]}
    assert client.post("/api/text", json=pages).status_code == 200
    assert client.get("/sample/story.json").status_code == 200


def test_browsers_check_for_newer_files(client):
    assert client.get("/app.js").headers["cache-control"] == "no-cache"
    assert client.get("/api/session").headers["cache-control"] == "no-store"


def test_without_settings_nobody_signs_in(client, monkeypatch):
    monkeypatch.delenv("JUDGE_CODE")
    monkeypatch.delenv("GOOGLE_CLIENT_ID")
    asked = []
    monkeypatch.setattr(limits, "_count", lambda changes: asked.append(changes) or (False, [0] * len(changes)))
    assert client.get("/api/session").json() == {"needed": False, "kind": "", "google": "", "judges": False}
    assert client.post("/api/speech", json=LINE).status_code == 200
    # Each visitor still has their own limit, and the address itself is not kept.
    assert len(asked[0]) == 2 and "testclient" not in str(asked)


def test_the_owners_books_are_never_on_a_public_server(client, monkeypatch, tmp_path):
    (tmp_path / "Mine.pdf").write_bytes(b"%PDF-1")
    (tmp_path / "notes.txt").write_text("no")
    monkeypatch.setattr(rebound, "OWN_BOOKS", tmp_path)
    assert client.get("/api/own-books").json() == [] and client.get("/api/own-books/0").status_code == 404
    monkeypatch.delenv("REBOUND_PUBLIC")
    assert client.get("/api/own-books").json() == ["Mine.pdf"]
    assert client.get("/api/own-books/0").content == b"%PDF-1"
    assert client.get("/api/own-books/1").status_code == client.get("/api/own-books/-1").status_code == 404
    monkeypatch.setenv("VERCEL", "1")
    assert client.get("/api/own-books").json() == [] and client.get("/api/own-books/0").status_code == 404


def test_a_judge_code_opens_everything_until_it_is_changed(client, monkeypatch):
    assert client.get("/api/session").json() == {"needed": True, "kind": "", "google": "client", "judges": True}
    reply = client.post("/api/session", json={"code": f" {CODE} "})
    cookie = reply.headers["set-cookie"]
    assert all(part in cookie for part in ("HttpOnly", "Secure", "SameSite=lax")) and CODE not in cookie
    assert client.get("/api/session").json()["kind"] == "judge"
    assert client.post("/api/speech", json=LINE).status_code == 200
    monkeypatch.setenv("JUDGE_CODE", "another-long-judge-code")
    assert client.post("/api/speech", json=LINE).status_code == 401


def test_google_sign_in_keeps_no_name_or_email(client):
    cookie = client.post("/api/session", json={"credential": "good"}).headers["set-cookie"]
    assert not any(part in cookie for part in ("12345", "asha", "Asha"))
    assert client.post("/api/speech", json=LINE).status_code == 200
    # The same person has the same limits on every device.
    assert access.as_google("good") == access.as_google("good")


def test_signing_out(client):
    client.post("/api/session", json={"code": CODE})
    assert client.delete("/api/session").status_code == 204
    assert client.post("/api/speech", json=LINE).status_code == 401


@pytest.mark.parametrize("body, status", [
    ({"code": "wrong"}, 401), ({}, 401), ({"credential": "bad"}, 401), ({"credential": "offline"}, 502),
    ({"code": "a" * 201}, 422)])
def test_bad_sign_in_is_explained(client, body, status):
    reply = client.post("/api/session", json=body)
    assert reply.status_code == status and reply.json()["message"] and "set-cookie" not in reply.headers


def test_a_short_or_missing_code_never_works(client, monkeypatch):
    for code in ("short", ""):
        monkeypatch.setenv("JUDGE_CODE", code)
        assert client.post("/api/session", json={"code": code}).status_code == 401


def test_a_changed_or_old_ticket_is_refused(client, monkeypatch):
    good = access.ticket(access.Visitor("google", "abc"))
    assert access.read(good) == ("google", "abc")
    for bad in (good.replace("google", "judge"), good.replace("abc", "abd"), good[:-1], "a.b.c.d", "é.b.1.é", "", None):
        assert access.read(bad) is None
    now = access.time.time()
    monkeypatch.setattr(access.time, "time", lambda: now + access.LASTS + 1)
    assert access.read(good) is None


def test_a_laptop_needs_no_sign_in(client, monkeypatch):
    monkeypatch.delenv("REBOUND_PUBLIC")
    assert client.get("/api/session").json()["needed"] is False
    assert client.post("/api/speech", json=LINE).status_code == 200
