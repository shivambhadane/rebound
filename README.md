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

Open http://localhost:8000.

Scanning costs about ₹0.50 a page and narration about ₹2 per 1,000 characters. Each sentence is paid for once and then replayed from your browser.

## What works today

- Open the sample story without adding anything.
- Add a PDF, JPG or PNG up to 100 MB, with hundreds of pages. Text pages are free.
- Find your books again on the Add screen, at the place you stopped, or remove them.
- Read clean text without headers, footers and page numbers, in a 3D book with paper that bends. Turn pages with buttons, keys, dragging or swiping. Press Original to see the page as it was.
- Choose one of five lights and a text size. Your place, light and size are kept in this browser.
- Tap a word to see what it means in that sentence. Explain, simplify or translate a line or a paragraph, or summarise the pages you can see. Help can be in English or any of 10 Indian languages.
- Hear a word or an answer aloud, in English, Hindi or Marathi.
- Highlight lines and find them again in one list.
- Listen from any sentence, at 0.75 to 2 times the speed. The spoken sentence is tinted and underlined, and the pages turn by themselves.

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

- Reading without seeing: control by voice, touch or keyboard
- Notes on highlights, and recall questions
- Eight more Indian languages

## Where your book goes

The file, its text and its narration stay in your browser. The server keeps nothing.

- **A page with real text** is read on your device, free. The server tidies the text and forgets it.
- **A scanned page, a photo, or text damaged by an old font** is sent to Sarvam as a picture, up to three pages at a time, as you reach it.
- **A line you ask to hear or explain** is sent to Sarvam once. The answer is then kept in your browser.

## Spending limits

| Limit | Amount |
| --- | --- |
| Everyone together, each day | ₹100, or the amount in `REBOUND_DAY_RUPEES` |
| Each visitor, each day, on a public server | 6 scanned pages, 15,000 letters of narration, 200 questions, 10,000 letters of translation |

To stop every paid call, set `REBOUND_PAID=off`, or set the key `rebound:off` to `1` in the online counter, which works at once. A public server also needs that counter (Upstash Redis). Without it, no paid calls are made. The counter holds only daily numbers under a scrambled visitor code, for two days.

## Known limits

- Some Hindi and Marathi PDFs give damaged text, so their pages are scanned and cost money.
- Numbered lists can split after the number.
- **Do not put this version on a public address.** It has not been moved to Vercel yet. The limits below are built, but have not been tried with a real online counter.
- Real Sarvam calls have been tried on one 4-page English PDF and on one made-up page photo each in English, Hindi and Marathi. The automated tests use simulated replies.
- Clearing the browser's data removes your books, and a book added on one device is not on another.

## Files

| File | Job |
| --- | --- |
| `app.py` | Routes and validation |
| `limits.py` | Daily limits and the off switch for paid calls |
| `sarvam.py` | Every call to Sarvam |
| `text.py` | Page cleaning and sentence splitting |
| `testbench.py`, `testbench.html` | The backend test page |
| `static/library.js` | Keeps books, files and narration in the browser |
| `static/shelf.js` | Turns a file into a book, and reads scans as they are needed |
| `static/book.js` | Draws the 3D book |
| `static/pdf.js` | Reads PDFs and photos in the browser (PDF.js, Apache 2.0) |
| `static/help.js` | Asks for help with words and text, and saves the answers |
| `static/home.js` | The steps shown on the landing page |
| `static/sample/` | The sample story |
| `static/` | The landing page and the reader |

The architecture, design, decisions and test results are in [docs/](docs/README.md).

## Test the backend by hand

```sh
REBOUND_TEST=1 .venv/bin/uvicorn app:app --reload
```

Open http://localhost:8000/test. It checks bad requests, opens a file page by page and tries every kind of help. Never set `REBOUND_TEST` on a public server.

## Test it

```sh
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/pytest
```

## Privacy and credits

Scanned pages, and any text you ask to hear, explain or translate, are sent to Sarvam. Add only books you have the right to use. Fonts are Tiro Devanagari Marathi, Mukta, Google Sans and Host Grotesk, under the SIL Open Font License in `static/fonts/`.
