"""Rebound: routes and validation. The browser keeps the book; the server keeps nothing."""

import hashlib
import io
import logging
import os
from pathlib import Path
from typing import Annotated, Literal

from dotenv import load_dotenv
from fastapi import FastAPI, Path as Segment, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel, Field
from starlette.datastructures import UploadFile

import access
import limits
import sarvam
import text

ROOT = Path(__file__).parent
load_dotenv(ROOT / ".env")
logging.basicConfig(level=logging.INFO)
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("rebound")

MAX_STORY = 14_000  # Letters sent with one question.
MAX_RECORDING = 1024 * 1024
MAX_PICTURES = 3
MAX_PICTURE_BYTES = 4 * 1024 * 1024  # Vercel refuses requests over 4.5 MB.


class Problem(Exception):
    """An error with a message written for the reader."""

    def __init__(self, status: int, message: str):
        self.status, self.message = status, message


def file_type(data: bytes) -> str | None:
    """A picture's type, from its contents."""
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    return None


# --- Routes ---

app = FastAPI(title="Rebound")


@app.exception_handler(Problem)
async def show_problem(_: Request, problem: Problem):
    return JSONResponse({"message": problem.message}, problem.status)


@app.exception_handler(RequestValidationError)
async def show_bad_request(_: Request, __: RequestValidationError):
    # The details can hold the book's text, so they are neither shown nor logged.
    return JSONResponse({"message": "That could not be sent. Please reload the page and try again."}, 422)


@app.middleware("http")
async def add_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    # Ask before using a kept copy, or a browser can mix old and new files of the app. Unchanged files are not sent again.
    response.headers.setdefault("Cache-Control", "no-cache")
    # Google's sign-in must be told which site it is on. On a laptop without https it needs the looser rule.
    response.headers["Referrer-Policy"] = (
        "strict-origin-when-cross-origin" if limits.is_public() else "no-referrer-when-downgrade"
    )
    return response


class Block(BaseModel):
    text: str = Field(max_length=20_000)
    layout_tag: str = Field("paragraph", max_length=40)


class Page(BaseModel):
    number: int = Field(ge=1)
    blocks: list[Block] = Field(max_length=2_000)


class Pages(BaseModel):
    pages: list[Page] = Field(min_length=1, max_length=24)


@app.post("/api/text")
def clean_text(body: Pages):
    """Clean text the browser took from a PDF. Free: nothing goes to Sarvam.

    Send a page with its neighbours, so repeated headers can be recognised.
    """
    return {"pages": text.build_pages([page.model_dump() for page in body.pages])}


class HelpRequest(BaseModel):
    action: Literal["meaning", "explain", "simplify", "summarise"]
    text: str = Field(min_length=1, max_length=5_000)
    sentence: str = Field("", max_length=1_000)
    paragraph: str = Field("", max_length=5_000)
    language: str
    help_language: str


class TranslateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=5_000)
    language: str
    help_language: str


def check_help(body: HelpRequest | TranslateRequest) -> None:
    if body.language not in sarvam.LANGUAGES or body.help_language not in sarvam.LANGUAGES:
        raise Problem(400, "Please choose one of the listed languages.")
    if not any(c.isalnum() for c in body.text):
        raise Problem(400, "Please choose a word or some text first.")


SIGN_IN = "Sign in to use this. You can read text PDFs, and read or hear the sample story, without it."


def address_of(request: Request) -> str:
    # Vercel sets this header itself, so a visitor cannot choose it. Elsewhere it could be made up.
    if os.getenv("VERCEL"):
        return request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return request.client.host if request.client else ""


def paid(request: Request, kind: str, amount: int, call, *args):
    """Make a Sarvam call within the limits, turning failures into reader messages."""
    if not sarvam.has_key():
        raise Problem(503, "This is not set up on this server yet: it needs a Sarvam API key.")
    who, judge = address_of(request), None
    if access.is_on():
        visitor = access.read(request.cookies.get(access.COOKIE))
        if not visitor:
            raise Problem(401, SIGN_IN)
        who, judge = ".".join(visitor), visitor.kind == "judge"
    try:
        with limits.spend(kind, amount, who, judge):
            return call(*args)
    except limits.LimitReached as reached:
        raise Problem(429, str(reached)) from None
    except sarvam.SarvamError as error:
        raise Problem(429 if error.paused else 502, error.message) from None


@app.post("/api/help")
def get_help(body: HelpRequest, request: Request):
    """A word's meaning here, or a sentence or paragraph made easier.

    unsure is true when the text sent is not enough to answer.
    """
    check_help(body)
    words, paragraph = body.text.strip(), body.paragraph.strip()
    if body.action == "meaning":
        if len(words) > 100:
            raise Problem(400, "Choose a shorter phrase, or ask to explain the sentence.")
        if words not in body.sentence:
            raise Problem(400, "That word was not found in its sentence. Please choose it again.")
        answer = paid(
            request, "help", 1, sarvam.explain_word, words, body.sentence, paragraph or body.sentence, body.language, body.help_language
        )
        return {"unsure": answer is None, **(answer or {})}
    answer = paid(
        request, "help", 1, sarvam.explain_text, body.action, words, paragraph or words, body.language, body.help_language
    )
    return {"unsure": answer is None, **({"answer": answer} if answer else {})}


@app.post("/api/translate")
def translate(body: TranslateRequest, request: Request):
    check_help(body)
    if body.language == body.help_language:
        raise Problem(400, "This is already in that language. Choose another language for help.")
    parts = text.in_parts(body.text, sarvam.TRANSLATE_LIMIT)
    letters = sum(map(len, parts))
    return {"answer": paid(request, "translate", letters, sarvam.translate, parts, body.language, body.help_language)}


Line = Annotated[str, Field(max_length=600)]


class Story(BaseModel):
    """Lines the reader has already read. The browser leaves the rest out, so no answer can give the story away."""

    lines: list[Line] = Field(min_length=1, max_length=400)
    language: str
    help_language: str


class Question(Story):
    question: str = Field(min_length=1, max_length=500)


def check_story(body: Story) -> None:
    if body.language not in sarvam.LANGUAGES or body.help_language not in sarvam.LANGUAGES:
        raise Problem(400, "Please choose one of the listed languages.")
    if sum(map(len, body.lines)) > MAX_STORY:
        raise Problem(413, "That is too much text at once. Please try again from another page.")


@app.post("/api/recap")
def recap(body: Story, request: Request):
    """The story so far, in up to five points."""
    check_story(body)
    points = paid(request, "help", 1, sarvam.recap, body.lines, body.language, body.help_language)
    return {"unsure": not points, "points": points or []}


@app.post("/api/ask")
def ask(body: Question, request: Request):
    """Answer a question from the lines sent. line is the place of the one that shows it."""
    check_story(body)
    answer = paid(request, "help", 1, sarvam.ask, body.question.strip(), body.lines, body.language, body.help_language)
    return {"unsure": answer is None, **(answer or {})}


@app.post("/api/recall")
def recall(body: Story, request: Request):
    """Three questions about the lines sent."""
    check_story(body)
    questions = paid(request, "help", 1, sarvam.recall, body.lines, body.language, body.help_language)
    return {"unsure": not questions, "questions": questions or []}


class Reply(BaseModel):
    question: str = Field(min_length=1, max_length=600)
    answer: str = Field(min_length=1, max_length=600)
    line: str = Field("", max_length=600)
    reply: str = Field(min_length=1, max_length=1_000)


@app.post("/api/recall/check")
def check_recall(body: Reply, request: Request):
    """yes, partly or not_yet. Never a mark."""
    return {"result": paid(request, "choose", 1, sarvam.check_recall, body.question, body.answer, body.line, body.reply)}


class Paragraphs(BaseModel):
    paragraphs: list[Annotated[str, Field(min_length=1, max_length=1_500)]] = Field(min_length=1, max_length=10)


@app.post("/api/moods")
def moods(body: Paragraphs, request: Request):
    """The mood of each paragraph, for the storyteller's pace."""
    return {"moods": paid(request, "choose", 1, sarvam.moods, body.paragraphs)}


RECORDINGS = {"audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/wav": "wav", "audio/mpeg": "mp3"}


@app.post("/api/voice")
async def hear(request: Request):
    """What the reader said, and what they want. The recording is not kept."""
    too_long = Problem(413, "That was too long. Please ask in under 25 seconds.")
    if int(request.headers.get("content-length") or 0) > MAX_RECORDING + 16 * 1024:
        raise too_long
    async with request.form(max_files=1, max_fields=1) as form:
        sent = form.get("audio")
        recording = await sent.read(MAX_RECORDING + 1) if isinstance(sent, UploadFile) else b""
        mime = (sent.content_type or "").split(";")[0] if isinstance(sent, UploadFile) else ""
        seconds = str(form.get("seconds") or "")
    if len(recording) > MAX_RECORDING:
        raise too_long
    if not recording or mime not in RECORDINGS:
        raise Problem(400, "Nothing was recorded. Hold the button while you speak.")
    # The browser says how long it is, but a small file cannot claim to be shorter than its size allows.
    length = max(int(seconds) if seconds.isdecimal() else 0, len(recording) // 32_000, 1)
    heard, language = await run_in_threadpool(
        paid, request, "listen", min(length, 30), sarvam.listen, recording, f"question.{RECORDINGS[mime]}", mime
    )
    if not any(c.isalnum() for c in heard):
        return {"heard": "", "language": "", "command": "unclear"}
    wanted = await run_in_threadpool(paid, request, "choose", 1, sarvam.command, heard)
    return {"heard": heard, "language": language if language in sarvam.LANGUAGES else "", "command": wanted}


def as_pdf(pictures: list[bytes]) -> bytes:
    """One document, so that one scan job numbers the pages in order."""
    try:
        images = []
        for data in pictures:
            if file_type(data) not in ("jpg", "png"):
                raise ValueError
            image = Image.open(io.BytesIO(data))
            if image.width * image.height > 25_000_000:
                raise ValueError
            images.append(image.convert("RGB"))
    except (ValueError, OSError, Image.DecompressionBombError):
        raise Problem(415, "A page picture could not be read. Please open the book again.") from None
    out = io.BytesIO()
    images[0].save(out, "PDF", save_all=True, append_images=images[1:], resolution=150)
    return out.getvalue()


@app.post("/api/pages", status_code=202)
async def scan_pages(request: Request):
    """Send up to 3 page pictures to be read."""
    too_large = Problem(413, "These page pictures are too large. Please send fewer pages.")
    if int(request.headers.get("content-length") or 0) > MAX_PICTURE_BYTES + 64 * 1024:
        raise too_large
    async with request.form(max_files=MAX_PICTURES, max_fields=2) as form:
        language = form.get("language")
        pictures = [await p.read(MAX_PICTURE_BYTES + 1) for p in form.getlist("page") if isinstance(p, UploadFile)]
    if not pictures:
        raise Problem(400, "Please choose a page first.")
    if sum(map(len, pictures)) > MAX_PICTURE_BYTES:
        raise too_large
    if language not in sarvam.VOICES:
        raise Problem(400, "Please choose one of the listed languages.")
    document = await run_in_threadpool(as_pdf, pictures)
    # The same pictures give the same key, so asking twice is paid for once.
    digest = hashlib.sha256(language.encode())
    for picture in pictures:
        digest.update(hashlib.sha256(picture).digest())
    job_id = await run_in_threadpool(
        paid, request, "scan", len(pictures),
        sarvam.start_scan, document, "pages.pdf", "application/pdf", language, digest.hexdigest(),
    )
    return {"job_id": job_id}


@app.get("/api/pages/{job_id}")
def get_pages(job_id: str = Segment(pattern=r"^[A-Za-z0-9_-]{1,100}$")):
    """working, failed, or the clean pages. Page numbers count from the first picture sent."""
    try:
        result = sarvam.scan_status(job_id)
    except sarvam.Unreadable as error:
        return {"status": "failed", "message": error.message}
    except sarvam.SarvamError as error:
        raise Problem(429 if error.paused else 502, error.message) from None
    if result is None:
        return {"status": "working"}
    return {"status": "ready", "pages": text.build_pages(result)}


class SpeechRequest(BaseModel):
    text: str = Field(min_length=1, max_length=600)
    language: str


@app.post("/api/speech")
def speak(body: SpeechRequest, request: Request):
    """One sentence as an MP3. The browser keeps it, so it is paid for once."""
    if body.language not in sarvam.VOICES:
        raise Problem(400, "Please choose one of the listed languages.")
    if not any(c.isalnum() for c in body.text):
        raise Problem(400, "There are no words to read in this line.")
    clip = paid(request, "speech", len(body.text), sarvam.speak, body.text, body.language)
    return Response(clip, media_type="audio/mpeg", headers={"Cache-Control": "no-store"})


class SignIn(BaseModel):
    code: str = Field("", max_length=200)
    credential: str = Field("", max_length=5_000)


@app.get("/api/session")
def session(request: Request):
    """What this visitor may do, and how they can sign in."""
    visitor = access.read(request.cookies.get(access.COOKIE))
    return JSONResponse(
        {
            "needed": access.is_on(),
            "kind": visitor.kind if visitor else "",
            "google": access.google_client(),
            "judges": bool(access.judge_code()),
        },
        headers={"Cache-Control": "no-store"},
    )


@app.post("/api/session")
def sign_in(body: SignIn):
    """A judge's code, or Google's signed answer."""
    if not sarvam.has_key():
        raise Problem(503, "This is not set up on this server yet: it needs a Sarvam API key.")
    if body.credential:
        try:
            visitor = access.as_google(body.credential)
        except ConnectionError:
            raise Problem(502, "Google could not be reached. Please try again.") from None
        if not visitor:
            raise Problem(401, "Google could not sign you in. Please try again.")
    else:
        visitor = access.as_judge(body.code)
        if not visitor:
            raise Problem(401, "That judge code did not work. Check it, or open the judge link again.")
    response = JSONResponse({"kind": visitor.kind})
    response.set_cookie(
        access.COOKIE, access.ticket(visitor), max_age=access.LASTS, path="/api", httponly=True, samesite="lax",
        secure=limits.is_public(),
    )
    return response


@app.delete("/api/session", status_code=204)
def sign_out():
    response = Response(status_code=204)
    response.delete_cookie(access.COOKIE, path="/api")
    return response


# The owner's own PDFs. On their computer they go into the library by themselves; a public server never offers them.
OWN_BOOKS = Path(__file__).parent / "book"


def own_books() -> list[Path]:
    if limits.is_public() or not OWN_BOOKS.is_dir():
        return []
    return sorted(path for path in OWN_BOOKS.iterdir() if path.suffix.lower() == ".pdf" and path.is_file())


@app.get("/api/own-books")
def list_own_books():
    return JSONResponse([path.name for path in own_books()], headers={"Cache-Control": "no-store"})


@app.get("/api/own-books/{number}")
def get_own_book(number: int):
    books = own_books()
    if not 0 <= number < len(books):
        raise Problem(404, "This book is not here.")
    return Response(books[number].read_bytes(), media_type="application/pdf", headers={"Cache-Control": "no-store"})


if os.getenv("REBOUND_TEST") == "1":
    import testbench

    app.include_router(testbench.router)

if not os.getenv("VERCEL"):  # Vercel serves public/ itself, before a request reaches this app.
    app.mount("/", StaticFiles(directory=ROOT / "public", html=True))
