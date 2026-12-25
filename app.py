"""Rebound: routes, validation and saved files."""

import hashlib
import io
import json
import logging
import os
import threading
from collections import defaultdict
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

import pypdfium2 as pdfium
from dotenv import load_dotenv
from fastapi import FastAPI, Path as Segment, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel, Field
from starlette.datastructures import UploadFile

import sarvam
import text

ROOT = Path(__file__).parent
load_dotenv(ROOT / ".env")
logging.basicConfig(level=logging.INFO)
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("rebound")

DATA = ROOT / "data"
MAX_BYTES = 20 * 1024 * 1024
MAX_PAGES = 20  # Sarvam's limit for one scan.
MAX_PICTURES = 3
MAX_PICTURE_BYTES = 4 * 1024 * 1024  # Vercel refuses requests over 4.5 MB.
TYPES = {"pdf": "application/pdf", "jpg": "image/jpeg", "png": "image/png"}

pdf_lock = threading.Lock()  # PDFium is not thread-safe.
clip_locks: defaultdict[str, threading.Lock] = defaultdict(threading.Lock)


class Problem(Exception):
    """An error with a message written for the reader."""

    def __init__(self, status: int, message: str):
        self.status, self.message = status, message


# --- Saved files ---

def write_file(path: Path, data: bytes) -> None:
    """Replace a file in one step, so a reader never sees half of it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f"{path.name}.{uuid4().hex}.tmp")
    temporary.write_bytes(data)
    os.replace(temporary, path)


def save_book(book: dict) -> None:
    write_file(DATA / book["id"] / "book.json", json.dumps(book, ensure_ascii=False, indent=1).encode())


def load_book(book_id: UUID) -> dict:
    try:
        return json.loads((DATA / str(book_id) / "book.json").read_bytes())
    except FileNotFoundError:
        raise Problem(404, "This book was not found. It may have been removed.") from None


# --- Scanning ---

def file_type(data: bytes) -> str | None:
    """Trust the contents, not the file name."""
    if b"%PDF-" in data[:1024]:
        return "pdf"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    return None


def check_file(data: bytes) -> tuple[str, int]:
    """Return the file type and page count, or explain what is wrong."""
    if not data:
        raise Problem(400, "This file is empty. Please choose another one.")
    if len(data) > MAX_BYTES:
        raise Problem(413, "This file is larger than 20 MB. Try fewer pages or a smaller photo.")
    kind = file_type(data)
    if kind is None:
        raise Problem(415, "Rebound can read PDF, JPG and PNG files. Please choose one of those.")
    if kind != "pdf":
        return kind, 1
    try:
        with pdf_lock:
            document = pdfium.PdfDocument(data)
            count = len(document)
            document.close()
    except pdfium.PdfiumError:
        raise Problem(400, "This PDF could not be opened. It may be damaged or locked with a password.") from None
    if count == 0:
        raise Problem(400, "This PDF has no pages. Please choose another one.")
    if count > MAX_PAGES:
        raise Problem(400, f"This PDF has {count} pages. Please add up to {MAX_PAGES} pages at a time.")
    return kind, count


def scan(book: dict) -> None:
    """Runs in its own thread and always ends as ready or failed."""
    try:
        if not book.get("job_id"):
            original = DATA / book["id"] / f"original.{book['type']}"
            book["job_id"] = sarvam.start_scan(
                original.read_bytes(), f"book.{book['type']}", TYPES[book["type"]], book["language"], book["id"]
            )
            save_book(book)

        def report(done: int) -> None:
            if done != book["pages_done"]:
                book["pages_done"] = done
                save_book(book)

        raw_pages, partial = sarvam.finish_scan(book["job_id"], report)
        # Kept so that cleaning can be improved without paying to scan again.
        write_file(DATA / book["id"] / "raw.json", json.dumps(raw_pages, ensure_ascii=False).encode())
        pages = text.build_pages(raw_pages)
        if not any(page["paragraphs"] for page in pages):
            raise sarvam.SarvamError("No text was found. Try a clearer, straighter photo in good light.")
        book.update(status="ready", pages=pages, title=text.find_title(pages) or book["title"])
        if partial:
            book["message"] = "Some pages could not be read. Show the original to check them."
    except sarvam.SarvamError as error:
        book.update(status="failed", message=error.message)
    except Exception:
        log.exception("Scan of book %s failed", book["id"])
        book.update(status="failed", message="Something went wrong while reading this file. Please try again.")
    save_book(book)


def start_scan_thread(book: dict) -> None:
    threading.Thread(target=scan, args=(book,), daemon=True).start()


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Pick up scans that a restart interrupted. The book id is the job's
    # idempotency key, so this never pays for the same scan twice.
    for path in DATA.glob("*/book.json"):
        book = json.loads(path.read_bytes())
        if book["status"] == "scanning":
            start_scan_thread(book)
    yield


# --- Routes ---

app = FastAPI(title="Rebound", lifespan=lifespan)


@app.exception_handler(Problem)
async def show_problem(_: Request, problem: Problem):
    return JSONResponse({"message": problem.message}, problem.status)


@app.middleware("http")
async def add_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@app.post("/api/books", status_code=201)
async def add_book(request: Request):
    if int(request.headers.get("content-length") or 0) > MAX_BYTES + 64 * 1024:
        raise Problem(413, "This file is larger than 20 MB. Try fewer pages or a smaller photo.")
    async with request.form(max_files=1, max_fields=2) as form:
        upload, language = form.get("file"), form.get("language")
        if not isinstance(upload, UploadFile):
            raise Problem(400, "Please choose a file first.")
        name = Path(upload.filename or "").stem
        data = await upload.read(MAX_BYTES + 1)
    if language not in sarvam.VOICES:
        raise Problem(400, "Please choose Marathi, Hindi or English.")
    kind, count = await run_in_threadpool(check_file, data)
    if not sarvam.has_key():
        raise Problem(503, "Scanning is not set up on this server yet: it needs a Sarvam API key.")

    book = {
        "id": str(uuid4()),
        "title": name[:120] or "Untitled",
        "language": language,
        "type": kind,
        "page_count": count,
        "pages_done": 0,
        "status": "scanning",
        "pages": [],
    }

    def save():
        write_file(DATA / book["id"] / f"original.{kind}", data)
        save_book(book)

    await run_in_threadpool(save)
    start_scan_thread(book)
    return {"id": book["id"]}


# --- Stateless routes: the browser keeps the book, the server keeps nothing ---

class Block(BaseModel):
    text: str = Field(max_length=20_000)
    layout_tag: str = Field("paragraph", max_length=40)


class Page(BaseModel):
    number: int = Field(ge=1)
    blocks: list[Block] = Field(max_length=500)


class Pages(BaseModel):
    pages: list[Page] = Field(min_length=1, max_length=5)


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


def paid(call, *args):
    """Make a Sarvam call for a web request, turning failures into reader messages."""
    if not sarvam.has_key():
        raise Problem(503, "This is not set up on this server yet: it needs a Sarvam API key.")
    try:
        return call(*args)
    except sarvam.SarvamError as error:
        raise Problem(429 if error.paused else 502, error.message) from None


@app.post("/api/help")
def get_help(body: HelpRequest):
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
            sarvam.explain_word, words, body.sentence, paragraph or body.sentence, body.language, body.help_language
        )
        if answer and body.language == body.help_language:
            answer.pop("translation", None)
        return {"unsure": answer is None, **(answer or {})}
    answer = paid(sarvam.explain_text, body.action, words, paragraph or words, body.language, body.help_language)
    return {"unsure": answer is None, **({"answer": answer} if answer else {})}


@app.post("/api/translate")
def translate(body: TranslateRequest):
    check_help(body)
    if body.language == body.help_language:
        raise Problem(400, "This is already in that language. Choose another language for help.")
    parts = text.in_parts(body.text, sarvam.TRANSLATE_LIMIT)
    return {"answer": paid(sarvam.translate, parts, body.language, body.help_language)}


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
        raise Problem(400, "Please choose Marathi, Hindi or English.")
    document = await run_in_threadpool(as_pdf, pictures)
    if not sarvam.has_key():
        raise Problem(503, "Scanning is not set up on this server yet: it needs a Sarvam API key.")

    # The same pictures give the same key, so asking twice is paid for once.
    digest = hashlib.sha256(language.encode())
    for picture in pictures:
        digest.update(hashlib.sha256(picture).digest())
    try:
        job_id = await run_in_threadpool(
            sarvam.start_scan, document, "pages.pdf", TYPES["pdf"], language, digest.hexdigest()
        )
    except sarvam.SarvamError as error:
        raise Problem(429 if error.paused else 502, error.message) from None
    return {"job_id": job_id}


@app.get("/api/pages/{job_id}")
def get_pages(job_id: str = Segment(pattern=r"^[A-Za-z0-9_-]{1,100}$")):
    """working, failed, or the clean pages. Page numbers count from the first picture sent."""
    try:
        result = sarvam.scan_status(job_id)
    except sarvam.SarvamError as error:
        return {"status": "failed", "message": error.message}
    if result is None:
        return {"status": "working"}
    return {"status": "ready", "pages": text.build_pages(result[0])}


@app.get("/api/books/{book_id}")
def get_book(book_id: UUID):
    book = load_book(book_id)
    book.pop("job_id", None)
    return JSONResponse(book, headers={"Cache-Control": "no-store"})


@app.get("/api/books/{book_id}/original")
def get_original(book_id: UUID, page: int | None = None):
    """The uploaded file, or one page of it as an image.

    Phone browsers cannot show a PDF inside a page, so the reader uses images.
    """
    book = load_book(book_id)
    folder = DATA / book["id"]
    headers = {"Cache-Control": "private, max-age=3600"}
    original = folder / f"original.{book['type']}"
    if page is None or book["type"] != "pdf":
        return FileResponse(original, media_type=TYPES[book["type"]], headers=headers)
    if not 1 <= page <= book["page_count"]:
        raise Problem(404, "That page was not found.")

    image = folder / "scans" / f"{page}.jpg"
    if not image.exists():
        image.parent.mkdir(exist_ok=True)
        temporary = image.with_name(f"{uuid4().hex}.tmp")
        with pdf_lock:
            document = pdfium.PdfDocument(original)
            sheet = document[page - 1]
            width, height = sheet.get_size()
            # Bound the pixels: a PDF can claim a page of any size.
            picture = sheet.render(scale=1600 / max(width, height, 1)).to_pil().convert("RGB")
            document.close()
        picture.save(temporary, "JPEG", quality=85)
        os.replace(temporary, image)
    return FileResponse(image, media_type="image/jpeg", headers=headers)


@app.get("/api/books/{book_id}/audio/{page}/{paragraph}/{sentence}")
def get_audio(book_id: UUID, page: int, paragraph: int, sentence: int):
    """page is the printed "number"; paragraph and sentence count from 0."""
    book = load_book(book_id)
    try:
        if paragraph < 0 or sentence < 0:
            raise IndexError
        found = next(p for p in book["pages"] if p["number"] == page)
        words = found["paragraphs"][paragraph]["sentences"][sentence]
    except (StopIteration, IndexError):
        raise Problem(404, "That sentence was not found.") from None

    # Named by what is said and how, so a changed sentence or voice gets new audio.
    language = book["language"]
    recipe = json.dumps([sarvam.TTS_MODEL, sarvam.VOICES[language], language, words])
    name = hashlib.sha256(recipe.encode()).hexdigest()[:32]
    clip = DATA / book["id"] / "audio" / f"{name}.mp3"
    saved = clip.exists()
    if not saved:
        with clip_locks[f"{book['id']}/{name}"]:  # Two requests, one paid call.
            saved = clip.exists()
            if not saved:
                if not sarvam.has_key():
                    raise Problem(503, "Narration is not set up on this server yet: it needs a Sarvam API key.")
                try:
                    write_file(clip, sarvam.speak(words, language))
                except sarvam.SarvamError as error:
                    raise Problem(429 if error.paused else 502, error.message) from None
    headers = {"Cache-Control": "private, max-age=3600", "X-Audio": "saved" if saved else "new"}
    return FileResponse(clip, media_type="audio/mpeg", headers=headers)


if os.getenv("REBOUND_TEST") == "1":
    import testbench

    app.include_router(testbench.router)

app.mount("/", StaticFiles(directory=ROOT / "static", html=True))
