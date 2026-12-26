"""Turn scanned blocks into clean pages of paragraphs and sentences."""

import re
import unicodedata
from collections.abc import Callable
from typing import NamedTuple

TITLE_TAGS = {"headline", "sub-headline", "chapter-title", "section-title", "title"}
# Page furniture, and pictures whose "text" is not part of the story.
DROP_TAGS = {
    "header", "footer", "footnote", "page-number", "folio", "page-header", "page-footer",
    "image", "photograph", "chart", "diagram", "advertisement",
}

EDGE = 3  # Lines at the top and bottom of a page that may be furniture.
MAX_SENTENCE = 500  # Bulbul accepts 2,500; shorter clips start sooner.

CLOSERS = "\"'”’»)\\]"
# A danda ends a sentence even when the scan lost the space after it.
SENTENCE_END = re.compile(rf"[।॥]+[{CLOSERS}]*|[.?!…]+[{CLOSERS}]*(?=\s|$)")
ABBREVIATIONS = {
    "mr", "mrs", "ms", "dr", "prof", "st", "sr", "jr", "vs", "no", "etc", "e.g", "i.e", "p", "pp", "ed", "vol", "fig",
    "डॉ", "श्री", "सौ", "प्रा", "कु", "पं", "रा", "चि", "स्व", "ता", "इ", "उदा", "क्र", "मो", "प्रो",
}
# One written syllable: conjunct consonants plus vowel signs, or a lone vowel.
_CONSONANT = "[\u0915-\u0939]\u093c?"
AKSHARA = re.compile(
    rf"(?:{_CONSONANT}\u094d)*(?:{_CONSONANT}|[\u0904-\u0914\u0972])[\u093e-\u094c]?[\u0901-\u0903]?"
)


def clean(text: str) -> str:
    """Undo line wrapping and scan noise inside one block."""
    text = unicodedata.normalize("NFC", text)
    text = re.sub(r"<[a-zA-Z/][^>]*>", " ", text)
    text = re.sub(r"[\u200b\ufeff\u00ad]", "", text)
    text = re.sub(r"^\s*#{1,6}\s+", "", text)  # Scans mark headings and
    text = re.sub(r"\*+(?=[^\s*])|(?<=[^\s*])\*+", "", text)  # emphasis with Markdown signs.
    text = re.sub(r"(?<=[a-z])-[ \t]*\n\s*(?=[a-z])", "", text)
    text = re.sub(r"(?<=[\u0900-\u0b7f])\s*\|", "।", text)
    text = re.sub(r"\s+", " ", text).strip()
    return re.sub(r"\s+(?=[।॥,;?!])", "", text)


def _has_words(text: str) -> bool:
    return any(c.isalnum() for c in text)


def _is_initial(word: str) -> bool:
    return bool(AKSHARA.fullmatch(word)) or (len(word) == 1 and word.isalpha() and word.isupper())


def _is_real_end(text: str, start: int, match: re.Match) -> bool:
    after = text[match.end():].lstrip()
    if not after:
        return True
    # "Stop!" he said. / He waited... then left.
    if after[0].islower() and after[0].isascii():
        return False
    if match.group() != ".":
        return True

    before = text[start:match.start()]
    word = before.split()[-1].lstrip("\"'“‘(") if before.split() else ""
    if word.lower() in ABBREVIATIONS or before.strip().isdigit():
        return False
    if len(word) == 1 and word.isascii() and word.isupper() and word != "I":
        return False
    # Initials such as पु. ल. देशपांडे come in runs; a lone हो. is a sentence.
    if AKSHARA.fullmatch(word):
        following = after.split()[0]
        previous = text[:match.start()].split()[-2:-1]
        if following.endswith(".") and _is_initial(following[:-1]):
            return False
        if previous and previous[0].endswith(".") and _is_initial(previous[0][:-1]):
            return False
    return True


def _shorten(sentence: str) -> list[str]:
    parts = []
    while len(sentence) > MAX_SENTENCE:
        window = sentence[:MAX_SENTENCE]
        cut = max(window.rfind(mark) for mark in (", ", "; ", "– ", "— ")) + 1
        if cut < MAX_SENTENCE // 3:
            cut = window.rfind(" ")
        if cut <= 0:
            cut = MAX_SENTENCE
        parts.append(sentence[:cut].strip())
        sentence = sentence[cut:].strip()
    return parts + [sentence]


def split_sentences(text: str) -> list[str]:
    pieces, start = [], 0
    for match in SENTENCE_END.finditer(text):
        if _is_real_end(text, start, match):
            pieces.append(text[start:match.end()].strip())
            start = match.end()
    pieces.append(text[start:].strip())

    sentences: list[str] = []
    for piece in filter(None, pieces):
        if _has_words(piece):
            sentences.extend(_shorten(piece))
        elif sentences:  # A stray mark belongs to the sentence before it.
            sentences[-1] += " " + piece
    return sentences


def _tag(block: dict) -> str:
    return re.sub(r"[\s_]+", "-", (block.get("layout_tag") or "paragraph").strip().lower())


def _is_page_number(text: str) -> bool:
    return bool(re.fullmatch(r"\W*(?:(?:page|पृष्ठ|पान)\s*)?\d{1,4}\W*", text, re.IGNORECASE))


def _running_key(text: str) -> str:
    """Compare running headers without the page number beside them."""
    return re.sub(r"[\W\d_]+", "", text).lower()


class Kept(NamedTuple):
    tag: str
    text: str
    box: list[float] | None = None  # On a scan: left, top, right, bottom, from 0 to 1.
    lines: tuple[str, ...] = ()  # As printed, so the browser can find each word on the scan.


def _trim(blocks: list[Kept], unwanted: Callable[[str, str], bool]) -> list[Kept]:
    """Drop unwanted lines from the top and bottom of a page."""
    def drop(block):
        return unwanted(block.tag, block.text)

    start, end = 0, len(blocks)
    while start < end and drop(blocks[start]):
        start += 1
    while end > start and drop(blocks[end - 1]):
        end -= 1
    return blocks[start:end]


def _split_header(block: dict) -> list[dict]:
    """A scan can join the running header and the title below it into one header. Keep the title."""
    if _tag(block) not in ("header", "page-header"):
        return [block]
    first, *rest = re.split(r"\n\s*\n", (block.get("text") or "").strip())
    rest = [part for part in rest if not re.search(r"\d", part)]
    if rest:
        block = {**block, "bbox_norm": None}  # Its box is around both.
    return [{**block, "text": first}, *({**block, "text": part, "layout_tag": "headline"} for part in rest)]


def build_pages(raw_pages: list[dict]) -> list[dict]:
    """raw_pages: [{"number": 1, "blocks": [{text, layout_tag, reading_order, bbox_norm}]}]"""
    pages = []
    for raw in sorted(raw_pages, key=lambda p: p["number"]):
        blocks = sorted(raw["blocks"], key=lambda b: b.get("reading_order") or 10**6)
        kept = [
            Kept(_tag(b), clean(b.get("text") or ""), b.get("bbox_norm"), tuple(filter(None, map(clean, (b.get("text") or "").split("\n")))))
            for block in blocks for b in _split_header(block)
        ]
        kept = [each for each in kept if each.tag not in DROP_TAGS and _has_words(each.text)]
        pages.append((raw["number"], kept))

    # The scan can label page furniture as text, so also check page edges.
    def is_stray_number(tag: str, text: str) -> bool:
        return tag not in TITLE_TAGS and _is_page_number(text)

    pages = [(number, _trim(kept, is_stray_number)) for number, kept in pages]
    counts: dict[str, int] = {}
    for _, kept in pages:
        # A running header can be several lines, so look a little way in.
        for key in {_running_key(text) for _, text, *_ in kept[:EDGE] + kept[-EDGE:]}:
            counts[key] = counts.get(key, 0) + 1

    titles: dict[str, int] = {}
    for _, kept in pages:
        for text in {text for tag, text, *_ in kept[:EDGE] + kept[-EDGE:] if tag in TITLE_TAGS}:
            titles[text] = titles.get(text, 0) + 1

    def is_running_header(text: str) -> bool:
        """A short, unpunctuated line at the edge of more than one page."""
        key = _running_key(text)
        # "38 EAT THAT FROG!" is a header: its page number gives it away.
        numbered = re.search(r"^\d{1,4}\s+\S|\S\s+\d{1,4}$", text)
        ends_sentence = re.search(rf"[।॥.?!…][{CLOSERS}]*$", text) and not numbered
        return bool(key) and counts.get(key, 0) > 1 and len(text) <= 200 and not ends_sentence

    result = []
    for number, kept in pages:

        def is_furniture(tag: str, text: str) -> bool:
            # A header set in large type looks like a title. Real titles are
            # not repeated word for word, and "Chapter 1" differs from "Chapter 2".
            if tag in TITLE_TAGS:
                return titles.get(text, 0) > 1 and bool(_running_key(text))
            return is_running_header(text) or _is_page_number(text)

        kept = _trim(kept, is_furniture)
        result.append({
            "number": number,
            "paragraphs": [
                {
                    "kind": "title" if tag in TITLE_TAGS else "paragraph", "sentences": split_sentences(text),
                    **({"box": box, "lines": lines} if box else {}),
                }
                for tag, text, box, lines in kept
            ],
        })
    return result


def in_parts(text: str, limit: int) -> list[str]:
    """Group whole sentences into parts no longer than limit (at least MAX_SENTENCE)."""
    parts: list[str] = []
    for sentence in split_sentences(text):
        if parts and len(parts[-1]) + 1 + len(sentence) <= limit:
            parts[-1] += " " + sentence
        else:
            parts.append(sentence)
    return parts
