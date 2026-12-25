# Rebound

Rebound makes any PDF feel like a real book. Many of us read PDFs because we can't buy every book, but a PDF never feels like one.

Today it turns a PDF, scan or photo into a book with turning pages, five reading lights, word meanings and narration, in English, Hindi or Marathi. Eyes-free reading is **planned and does not work yet**.

It is an entry for the Read More Books track of the Sarvam Year-End Hackathon.

## Run it

You need Python 3.10 or newer and a [Sarvam API key](https://dashboard.sarvam.ai).

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp -n .env.example .env     # keeps an existing .env; then paste your key into it
.venv/bin/uvicorn app:app
```

Open http://localhost:8000. Run one server process only (no `--workers`): locks that prevent paying twice for a clip are held in memory.

Scanning costs about ₹0.50 a page and narration about ₹2 per 1,000 characters. Each sentence is paid for once and then replayed from `data/`.

## What works today

- Open the sample story without adding anything.
- Add one PDF, JPG or PNG, up to 20 MB and 20 pages.
- See scan progress, or what to try next if it fails.
- Read clean text without headers, footers and page numbers, in a 3D book with paper that bends. Turn pages with buttons, keys, dragging or swiping. Press Original to see the scan.
- Choose one of five lights and a text size. Your place, light and size are kept in this browser.
- Tap a word to see what it means in that sentence, or summarise the pages you can see.
- Highlight lines and find them again in one list.
- Listen from any sentence. The spoken sentence is tinted and underlined, and the pages turn by themselves.

| Key | Action |
| --- | --- |
| Space | Start, pause or continue |
| Left / Right, or Page Up / Page Down | Turn the page |
| Arrow keys, on a sentence | Move between sentences |
| Shift + arrow keys, on a sentence | Choose a word |
| M, on a sentence | Meaning of the chosen word |
| H, on a sentence | Highlight it, or remove the highlight |
| Enter, on a sentence | Listen from there |

## Planned, not working yet

- A voice for the sample story
- Reading without seeing: control by voice, touch or keyboard
- Explaining, simplifying and translating a sentence or paragraph in the reader (they can be tried on the test page)
- Notes on highlights, and recall questions
- Eight more Indian languages

## Reading in the browser (new)

A PDF page with real text is read on the device, free. A scanned page, a photo, or text a font has damaged goes to Sarvam as a picture. Try it in section 4 of the test page. The main reader screen does not use this yet.

## Known limits

- Some Hindi and Marathi PDFs give damaged text, so their pages are scanned and cost money.
- Numbered lists can split after the number.
- **Do not put this version on a public address.** Spending limits, visitor limits and 24-hour deletion are not built yet.
- Real Sarvam calls have been tried on one 4-page English PDF, with 9 sentences narrated. Marathi and Hindi pages, photos, and page pictures sent from the browser have not been tried with real calls. The automated tests use simulated replies.
- A sentence that runs across two pages is read as two parts.

## Files

| File | Job |
| --- | --- |
| `app.py` | Routes, validation and saved files |
| `sarvam.py` | Every call to Sarvam |
| `text.py` | Page cleaning and sentence splitting |
| `testbench.py`, `testbench.html` | The backend test page |
| `static/book.js` | Draws the 3D book |
| `static/pdf.js` | Reads PDFs and photos in the browser (PDF.js, Apache 2.0) |
| `static/help.js` | Asks for help with words and text, and saves the answers |
| `static/home.js` | The steps shown on the landing page |
| `static/sample/` | The sample story |
| `static/` | The landing page and the reader |
| `data/` | Uploaded books and audio; never committed |

The architecture, design, decisions and test results are in [docs/](docs/README.md).

## Test the backend by hand

```sh
REBOUND_TEST=1 .venv/bin/uvicorn app:app --reload
```

Open http://localhost:8000/test. It shows timings, the raw scan beside the clean text, and whether each clip was new or saved. It lists every saved book, so never set `REBOUND_TEST` on a public server.

## Test it

```sh
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/pytest
```

## Privacy and credits

Scanned pages, and any text you ask to hear, explain or translate, are sent to Sarvam. Add only books you have the right to use. Fonts are Tiro Devanagari Marathi, Mukta, Google Sans and Host Grotesk, under the SIL Open Font License in `static/fonts/`.
