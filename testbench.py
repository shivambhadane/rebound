"""A rough page for testing the backend. Served only when REBOUND_TEST=1.

It lists every saved book, so never turn it on for a public server.
"""

import json
from uuid import UUID

from fastapi import APIRouter
from fastapi.responses import FileResponse

import app as rebound
import sarvam
import text

router = APIRouter(prefix="/test")


def raw_pages(book_id: UUID) -> list[dict]:
    try:
        return json.loads((rebound.DATA / str(book_id) / "raw.json").read_bytes())
    except FileNotFoundError:
        raise rebound.Problem(404, "No raw scan is saved for this book.") from None


@router.get("")
def page():
    return FileResponse(rebound.ROOT / "testbench.html", headers={"Cache-Control": "no-store"})


@router.get("/status")
def status():
    paths = sorted(rebound.DATA.glob("*/book.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    books = [json.loads(path.read_bytes()) for path in paths]
    return {
        "key": sarvam.has_key(),
        "voices": sarvam.VOICES,
        "books": [{k: book[k] for k in ("id", "title", "language", "status", "page_count")} for book in books],
    }


@router.get("/books/{book_id}/raw")
def raw(book_id: UUID):
    """What Sarvam returned, marked with what the cleaning kept."""
    def squash(value: str) -> str:
        return "".join(value.split())

    book = rebound.load_book(book_id)
    kept = {
        page["number"]: {squash("".join(p["sentences"])) for p in page["paragraphs"]} for page in book["pages"]
    }
    return [
        {
            "number": page["number"],
            "blocks": [
                {
                    "tag": block.get("layout_tag"),
                    "order": block.get("reading_order"),
                    "text": block.get("text") or "",
                    "kept": squash(text.clean(block.get("text") or "")) in kept.get(page["number"], ()),
                }
                for block in page["blocks"]
            ],
        }
        for page in raw_pages(book_id)
    ]


@router.post("/books/{book_id}/clean")
def clean_again(book_id: UUID):
    """Run the current text.py on the saved scan. Costs nothing."""
    book = rebound.load_book(book_id)
    book["pages"] = text.build_pages(raw_pages(book_id))
    if any(page["paragraphs"] for page in book["pages"]):
        book["status"] = "ready"
    rebound.save_book(book)
    return {"pages": len(book["pages"])}
