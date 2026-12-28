import json

import pytest
from fastapi.testclient import TestClient

import app as rebound
import sarvam
import text
from test_sarvam import server  # noqa: F401  (a fixture)

SENTENCE = "Meera faltered."
WORD = {"action": "meaning", "text": "faltered", "sentence": SENTENCE,
        "paragraph": f"The window opened by itself. {SENTENCE}", "language": "en-IN", "help_language": "hi-IN"}
MEANING = {"unsure": False, "meaning": "झिझकी", "simpler": "paused", "translation": "झिझकी"}


def as_sent(answer, helper="Hindi"):
    """The model's field names say which language to write in."""
    spoken = {"meaning": helper, "simpler": "English", "translation": helper}
    return {f"{k}_{spoken[k]}" if k in spoken else k: v for k, v in answer.items()}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test")
    return TestClient(rebound.app)


def reply(content):
    if not isinstance(content, str):
        content = json.dumps(content)
    return 200, {"id": "c", "created": 1, "model": "m", "object": "chat.completion", "choices": [
        {"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content}}]}


def test_word_meaning(client, server):  # noqa: F811
    seen, replies = server
    replies["completions"] = reply(as_sent(MEANING))
    assert client.post("/api/help", json=WORD).json() == MEANING
    sent = json.loads(seen[0].read())
    assert sent["model"] == "sarvam-105b-conversations"
    assert sent["response_format"]["json_schema"]["strict"] is True
    assert "Hindi" in sent["messages"][0]["content"] and SENTENCE not in sent["messages"][0]["content"]
    assert json.loads(sent["messages"][1]["content"]) == {k: WORD[v] for k, v in
                                                          (("word", "text"), ("sentence", "sentence"), ("paragraph", "paragraph"))}


@pytest.mark.parametrize("action, language, help_language, easy", [
    ("explain", "en-IN", "en-IN", True), ("simplify", "en-IN", "hi-IN", True), ("summarise", "en-IN", "hi-IN", False),
    ("meaning", "en-IN", "hi-IN", True), ("meaning", "mr-IN", "hi-IN", False)])
def test_english_help_asks_for_easy_words(client, server, action, language, help_language, easy):  # noqa: F811
    seen, replies = server
    replies["completions"] = reply({"unsure": True})
    client.post("/api/help", json={**WORD, "action": action, "language": language, "help_language": help_language})
    assert (sarvam.EASY_ENGLISH in json.loads(seen[0].read())["messages"][0]["content"]) is easy


def test_stray_colon_is_removed(client, server):  # noqa: F811
    server[1]["completions"] = reply(as_sent({**MEANING, "meaning": ": झिझकी"}))
    assert client.post("/api/help", json=WORD).json() == MEANING


def test_same_language_has_no_translation(client, server):  # noqa: F811
    server[1]["completions"] = reply(as_sent(MEANING, "English"))
    assert "translation" not in client.post("/api/help", json={**WORD, "help_language": "en-IN"}).json()


def test_unsure_and_unusable_answers(client, server):  # noqa: F811
    server[1]["completions"] = reply(as_sent({"unsure": True, "meaning": "", "simpler": "", "translation": ""}))
    assert client.post("/api/help", json=WORD).json() == {"unsure": True}
    for bad in ("not json", "[]", {"unsure": False}, as_sent({**MEANING, "meaning": " "}), as_sent({**MEANING, "simpler": None})):
        server[1]["completions"] = reply(bad)
        response = client.post("/api/help", json=WORD)
        assert response.status_code == 502 and "try again" in response.json()["message"]


@pytest.mark.parametrize("action", ["explain", "simplify"])
def test_text_help(client, server, action):  # noqa: F811
    seen, replies = server
    replies["completions"] = reply({"unsure": False, "answer": "She paused."})
    body = {"action": action, "text": SENTENCE, "language": "en-IN", "help_language": "en-IN"}
    assert client.post("/api/help", json=body).json() == {"unsure": False, "answer": "She paused."}
    assert json.loads(json.loads(seen[0].read())["messages"][1]["content"]) == {"text": SENTENCE}


def test_translation(client, server):  # noqa: F811
    seen, replies = server
    replies["translate"] = 200, {"request_id": "r", "translated_text": "वह रुकी।", "source_language_code": "en-IN"}
    long = " ".join(["She paused and looked back."] * 100)
    answer = client.post("/api/translate", json={"text": long, "language": "en-IN", "help_language": "hi-IN"})
    sent = [json.loads(r.read())["input"] for r in seen]
    assert " ".join(sent) == long and len(sent) == 2 and max(map(len, sent)) <= 2000
    assert answer.json() == {"answer": "वह रुकी। वह रुकी।"}


def test_bad_requests_are_never_paid_for(client, monkeypatch):
    for name in ("explain_word", "explain_text", "translate"):
        monkeypatch.setattr(sarvam, name, lambda *_: pytest.fail("paid for a bad request"))
    for change in ({"text": "missing"}, {"text": "..."}, {"language": "fr-FR"}, {"help_language": "xx"},
                   {"text": "a" * 101, "sentence": "a" * 101}):
        assert client.post("/api/help", json={**WORD, **change}).status_code == 400
    assert client.post("/api/help", json={**WORD, "text": "a" * 5001}).status_code == 422
    same = {"text": SENTENCE, "language": "en-IN", "help_language": "en-IN"}
    assert client.post("/api/translate", json=same).status_code == 400


def test_no_credit(client, server):  # noqa: F811
    server[1]["completions"] = 402, {"error": {"message": "secret"}}
    response = client.post("/api/help", json=WORD)
    assert response.status_code == 429 and "secret" not in response.text


def test_parts_keep_every_word():
    source = "It ran. It hid. It slept."
    assert text.in_parts(source, 16) == ["It ran. It hid.", "It slept."]


def test_a_repeated_word_is_not_offered_as_help(client, server):  # noqa: F811
    server[1]["completions"] = reply(as_sent({**MEANING, "simpler": "Faltered.", "translation": ""}))
    answer = client.post("/api/help", json=WORD).json()
    assert "simpler" not in answer and "translation" not in answer and answer["meaning"]


def test_long_answers_are_cut_short(client, server):  # noqa: F811
    server[1]["completions"] = reply({"unsure": False, "answer": "She ran. She hid. She slept."})
    body = {"action": "explain", "text": SENTENCE, "language": "en-IN", "help_language": "en-IN"}
    assert client.post("/api/help", json=body).json()["answer"] == "She ran. She hid."


def test_a_stuck_answer_is_asked_for_once_more(client, monkeypatch, server):  # noqa: F811
    seen, replies = server
    replies["completions"] = reply('{"unsure": false, "meaning_Hindi": "again and again')
    assert client.post("/api/help", json=WORD).status_code == 502
    assert [json.loads(r.read())["temperature"] for r in seen] == [0.2, 0.7]


def test_later_text_is_not_sent_with_a_line(client, server):  # noqa: F811
    seen, replies = server
    replies["completions"] = reply({"unsure": False, "answer": "She paused."})
    body = {**WORD, "text": SENTENCE, "paragraph": f"The window opened. {SENTENCE} A ghost came in."}
    client.post("/api/help", json={**body, "action": "explain"})
    client.post("/api/help", json={**body, "action": "simplify"})
    sent = [json.loads(json.loads(r.read())["messages"][1]["content"]) for r in seen]
    assert sent == [{"text": SENTENCE, "before": "The window opened."}, {"text": SENTENCE}]


def test_a_summary_has_a_start_a_middle_and_an_end(client, server):  # noqa: F811
    server[1]["completions"] = reply({"unsure": False, "start": "She ran. She fell.", "middle": "She hid.", "end": "She hid."})
    body = {"action": "summarise", "text": "It ran. It hid. It ate. It slept.", "language": "en-IN", "help_language": "en-IN"}
    assert client.post("/api/help", json=body).json()["answer"] == "She ran. She hid."


def test_a_summary_cannot_be_refused(client, server):  # noqa: F811
    # The model called half of all long or old-fashioned texts unsure, though every word was there.
    seen, replies = server
    replies["completions"] = reply({"start": "It ran.", "middle": "It hid.", "end": "It slept."})
    body = {"action": "summarise", "text": "It ran. It hid. It ate. It slept.", "language": "en-IN", "help_language": "en-IN"}
    assert client.post("/api/help", json=body).json() == {"unsure": False, "answer": "It ran. It hid. It slept."}
    sent = json.loads(seen[0].read())
    assert "unsure" not in json.dumps(sent)
