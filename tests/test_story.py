"""Help with the story so far, speaking to the book, and the storyteller's moods."""

import json

import pytest

import sarvam
from test_help import client, reply  # noqa: F401  (a fixture)
from test_sarvam import server  # noqa: F401  (a fixture)
from text import build_pages

LINES = ["There was an old book in the trunk.", "Meera opened it gently.", "The lamp grew brighter."]
STORY = {"lines": LINES, "language": "en-IN", "help_language": "en-IN"}


def choice(**answers):
    return 200, {"model": "sarvam-prism", "usage": {"input_tokens": 1, "output_tokens": 1}, "answers": {
        name: {"type": "choice", "choice": picked, "confidence": sure, "probabilities": {picked: 1.0}} for name, (picked, sure) in answers.items()}}


def sent(request):
    return json.loads(request.read())


def test_recap(client, server):  # noqa: F811
    seen, replies = server
    points = {f"point{n}": point for n, point in enumerate(["She found a book.", "She opened it.", "She opened it.", "", ""], 1)}
    replies["completions"] = reply({"unsure": False, **points})
    assert client.post("/api/recap", json=STORY).json() == {
        "unsure": False, "points": ["She found a book.", "She opened it."]}
    assert json.loads(sent(seen[0])["messages"][1]["content"]) == {"lines": "\n".join(LINES)}


@pytest.mark.parametrize("named, place", [("2", 1), ("line 3", 2), ("0", None), ("9", None), ("none", None)])
def test_an_answer_points_to_its_line(client, server, named, place):  # noqa: F811
    server[1]["completions"] = reply({"unsure": False, "answer": "Meera did.", "line": named})
    answer = client.post("/api/ask", json={**STORY, "question": "Who opened it?"}).json()
    assert answer == {"unsure": False, "answer": "Meera did.", "line": place}


def test_a_question_the_story_has_not_answered(client, server):  # noqa: F811
    server[1]["completions"] = reply({"unsure": True, "answer": "", "line": ""})
    assert client.post("/api/ask", json={**STORY, "question": "Who is the thief?"}).json() == {"unsure": True}


def test_recall_leaves_out_questions_without_a_line(client, server):  # noqa: F811
    found = {"question1": "Who opened the book?", "answer1": "Meera.", "line1": "2",
             "question2": "Who wrote it?", "answer2": "A king.", "line2": "40",
             "question3": "", "answer3": "", "line3": ""}
    server[1]["completions"] = reply({"unsure": False, **found})
    assert client.post("/api/recall", json=STORY).json()["questions"] == [
        {"question": "Who opened the book?", "answer": "Meera.", "line": 1}]


def test_checking_what_was_remembered(client, server):  # noqa: F811
    seen, replies = server
    replies["systemone"] = choice(remembers=("partly", 0.5))
    body = {"question": "Who opened it?", "answer": "Meera.", "line": LINES[1], "reply": "A girl"}
    assert client.post("/api/recall/check", json=body).json() == {"result": "partly"}
    assert sent(seen[0])["state"]["reply"] == "A girl"


@pytest.mark.parametrize("path, change, status", [
    ("/api/recap", {"lines": []}, 422),
    ("/api/recap", {"language": "fr-FR"}, 400),
    ("/api/recap", {"lines": ["a" * 600] * 30}, 413),
    ("/api/ask", {"question": ""}, 422),
    ("/api/moods", {"paragraphs": ["a"] * 11}, 422),
])
def test_bad_story_requests_are_never_paid_for(client, monkeypatch, path, change, status):  # noqa: F811
    monkeypatch.setattr(sarvam, "_client", lambda: pytest.fail("paid"))
    assert client.post(path, json={**STORY, **change}).status_code == status


def test_moods_are_plain_when_unsure(client, server):  # noqa: F811
    server[1]["systemone"] = choice(p1=("tense", 0.9), p2=("sad", 0.4))
    assert client.post("/api/moods", json={"paragraphs": ["Run!", "He left."]}).json() == {"moods": ["tense", "neutral"]}


# --- Speaking to the book ---

def speak(client, recording=b"sound", mime="audio/webm;codecs=opus", seconds="2"):  # noqa: F811
    return client.post("/api/voice", files={"audio": ("q", recording, mime)}, data={"seconds": seconds})


@pytest.mark.parametrize("words, picked, sure, wanted", [
    ("Next page", "next_page", 0.95, "next_page"),
    ("Next page", "next_page", 0.4, "unclear"),  # Nothing happens by mistake.
    ("Who is Meera?", "question", 0.38, "question"),  # Answering changes nothing, so it may try.
    ("मीरा कौन है?", "next_page", 0.3, "question"),
    ("Explain that line again", "explain", 0.4, "explain"),
    ("Why did the window open?", "explain", 0.36, "question"),  # It is about the story.
])
def test_what_was_spoken(client, server, words, picked, sure, wanted):  # noqa: F811
    seen, replies = server
    replies["speech-to-text"] = 200, {"request_id": "r", "transcript": words, "language_code": "hi-IN"}
    replies["systemone"] = choice(command=(picked, sure), pen=("none", 0.9), into=("none", 0.9))
    assert speak(client).json() == {"heard": words, "language": "hi-IN", "command": wanted}
    assert b"saaras:v4" in seen[0].read()


@pytest.mark.parametrize("words, wanted", [
    ("What does this mean?", "explain"), ("इसका मतलब क्या है?", "explain"), ("याचा अर्थ काय?", "explain"), ("Undo that.", "undo"), ("Test my memory", "remember"),
])
def test_everyday_sayings_need_no_choice(client, server, words, wanted):  # noqa: F811
    seen, replies = server
    replies["speech-to-text"] = 200, {"request_id": "r", "transcript": words, "language_code": "hi-IN"}
    assert speak(client).json()["command"] == wanted
    assert len(seen) == 1  # The recording only.


@pytest.mark.parametrize("words, command, pen, into, more", [
    ("Highlight this in pink", "highlight", ("pink", 0.9), ("none", 0.9), {"pen": "pink"}),
    ("Highlight this", "highlight", ("green", 0.4), ("none", 0.9), {}),  # Not sure, so the reader's own colour is used.
    ("इसे मराठी में बताओ", "translate", ("none", 0.9), ("mr-IN", 0.8), {"into": "mr-IN"}),
    ("Next page", "next_page", ("pink", 0.9), ("mr-IN", 0.9), {}),  # Neither belongs to this command.
])
def test_the_colour_and_the_language_that_were_spoken(client, server, words, command, pen, into, more):  # noqa: F811
    seen, replies = server
    replies["speech-to-text"] = 200, {"request_id": "r", "transcript": words, "language_code": "hi-IN"}
    replies["systemone"] = choice(command=(command, 0.9), pen=pen, into=into)
    assert speak(client).json() == {"heard": words, "language": "hi-IN", "command": command, **more}
    assert len(seen) == 2  # One recording and one choice, whatever was asked.


def test_silence_is_not_sent_on(client, server):  # noqa: F811
    seen, replies = server
    replies["speech-to-text"] = 200, {"request_id": "r", "transcript": " . ", "language_code": None}
    assert speak(client).json()["command"] == "unclear"
    assert len(seen) == 1


@pytest.mark.parametrize("recording, mime, status", [
    (b"", "audio/webm", 400), (b"sound", "text/plain", 400), (b"a" * (1024 * 1024 + 1), "audio/webm", 413),
])
def test_unsuitable_recordings_are_never_paid_for(client, monkeypatch, recording, mime, status):  # noqa: F811
    monkeypatch.setattr(sarvam, "_client", lambda: pytest.fail("paid"))
    assert speak(client, recording, mime).status_code == status


def test_a_long_recording_cannot_claim_to_be_short(client, monkeypatch):  # noqa: F811
    counted = []
    monkeypatch.setattr(sarvam, "listen", lambda *_: ("", ""))
    import app
    real = app.paid
    monkeypatch.setattr(app, "paid", lambda request, kind, amount, *rest: counted.append((kind, amount)) or real(request, kind, amount, *rest))
    speak(client, b"a" * 640_000, seconds="1")
    speak(client, seconds="7")
    assert counted == [("listen", 20), ("listen", 7)]


def test_every_language_has_a_voice():
    assert len(sarvam.LANGUAGES) == 11 and set(sarvam.VOICES) == set(sarvam.LANGUAGES)


# --- Scans keep where their words are ---

def test_a_scanned_paragraph_keeps_its_place_and_lines():
    block = {"text": "The fox ran\non. It hid.", "layout_tag": "paragraph", "bbox_norm": [0.1, 0.2, 0.9, 0.4]}
    paragraph = build_pages([{"number": 1, "blocks": [block]}])[0]["paragraphs"][0]
    assert paragraph["sentences"] == ["The fox ran on.", "It hid."]
    assert paragraph["box"] == [0.1, 0.2, 0.9, 0.4] and list(paragraph["lines"]) == ["The fox ran", "on. It hid."]


def test_a_running_header_beside_a_page_number_is_removed():
    pages = build_pages([{"number": n, "blocks": [
        {"text": f"{36 + n} EAT THAT FROG!", "layout_tag": "paragraph"}, {"text": f"Part {n} of it.", "layout_tag": "paragraph"},
    ]} for n in (1, 2, 3)])
    assert [p["sentences"] for page in pages for p in page["paragraphs"]] == [["Part 1 of it."], ["Part 2 of it."], ["Part 3 of it."]]
