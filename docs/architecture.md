# Architecture

The browser opens and keeps the book. A small FastAPI server holds the Sarvam key, makes the paid calls and stores nothing. The move to this design has started and is not finished.

## Design for release

```mermaid
flowchart TB
  subgraph device["Reader's device"]
    ui["Reader screen"]
    pdf["pdf.js<br>opens files, takes text, draws scans"]
    db[("IndexedDB<br>books, audio, answers, notes")]
    ui --> pdf
    ui <--> db
  end
  subgraph server["Server: FastAPI, stores nothing"]
    app["app.py<br>routes, checks, limits"]
    text["text.py<br>cleans text, splits sentences"]
    sarvam["sarvam.py<br>the only file that calls Sarvam"]
    app --> text
    app --> sarvam
  end
  pdf -- "page text or pictures" --> app
  ui -- "one sentence or question" --> app
  sarvam --> api["Sarvam<br>Document AI, Bulbul, 105B,<br>Prism, Saaras, Translate"]
```

## How a page is read

1. The reader opens a PDF or photo. The file stays on the device.
2. `pdf.js` checks the page for text. It needs a scan if under 60% of the letters are in the chosen script, over 1% of the characters are damaged, or it is a picture with almost no text.
3. **Good text** goes to `/api/text` with the pages on either side, so repeated headers can be spotted. This is free and never reaches Sarvam.
4. **Anything else** goes to `/api/pages` as a picture, and Document AI reads it.
5. Both ways use `text.py`, which removes headers, footers, footnotes and page numbers, then splits the sentences.

## What is built

| Part | Now | At release |
| --- | --- | --- |
| Opening a file | The main reader uploads it; the test page opens it in the browser | Always in the browser |
| Books and audio | Saved on the server in `data/` | Saved in IndexedDB |
| Sarvam products | Document AI and Bulbul | All six |
| Languages | Marathi, Hindi, English | 10 Indian languages and English |
| Web files | `static/` | `public/`, on Vercel |
| Limits on paid calls | None | Daily limits and an off switch |

## API

| Method and path | Purpose | State |
| --- | --- | --- |
| `POST /api/text` | Clean text taken from a PDF, up to 5 pages | Built |
| `POST /api/pages` | Send up to 3 page pictures to be read | Built |
| `GET /api/pages/{job_id}` | Working, failed or the clean pages | Built |
| `POST /api/speech` | Audio for one sentence | Planned |
| `POST /api/help` | Meaning, explanation, summary or catch-up | Planned |
| `POST /api/translate` | Translate a word, sentence or paragraph | Planned |
| `POST /api/moods` | Mood of up to 10 paragraphs | Planned |
| `POST /api/voice` | A recording becomes a command or an answer | Planned |
| `POST /api/recall` | Create or check recall questions | Planned |
| `/api/books` and the paths under it | Upload, scan and narrate a book saved on the server | Built; to be removed |

`/test` appears only when `REBOUND_TEST=1`. It lists every saved book, so it must never be on for a public server.

## Book data

The browser will keep each book as a title, language, reading place, chapters, paragraphs and marks. A paragraph holds its page, mood and sentences. Every feature uses the sentence ID, so the highlight, voice, notes and place stay together.

## Safety

- The key lives in `.env` or the host's settings, and only the server reads it.
- Logs hold an error's type and status, never the key or book text.
- Readers see plain messages, never raw errors.
- Unread text is removed in code before a question is sent.
- The same page pictures use the same job key, so sending them again should not start a second paid scan.
