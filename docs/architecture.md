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
| Sarvam products | Document AI, Bulbul, 105B and Translate | All six |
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
| `POST /api/help` | Meaning of a word; explain, simplify or summarise a sentence or paragraph | Built; page summary and catch-up planned |
| `POST /api/translate` | Translate a sentence or paragraph | Built |
| `POST /api/moods` | Mood of up to 10 paragraphs | Planned |
| `POST /api/voice` | A recording becomes a command or an answer | Planned |
| `POST /api/recall` | Create or check recall questions | Planned |
| `/api/books` and the paths under it | Upload, scan and narrate a book saved on the server | Built; to be removed |

`/test` appears only when `REBOUND_TEST=1`. It lists every saved book, so it must never be on for a public server.

## Help with words and text

`static/help.js` asks the questions and saves every answer in IndexedDB, so asking again is free. A word is sent with its sentence and paragraph only. When that is not enough, the answer is marked `unsure` and the reader sees "I can't tell from this page". The main reader uses it for word meanings and page summaries; the test page has the rest.

## The book

`static/book.js` draws the real book with WebGL2: a cloth cover with the book's own title, paper that bends, a desk and five lights. It began as `design/rebound-real-book.html`. `app.js` gives it the sentences; it reports page turns and taps.

- **Splitting:** each word is measured once, then the whole book is split with arithmetic. A new text size splits it again and returns to the same sentence. A sentence moves whole to the next page when that leaves a gap of under three lines; otherwise it runs on.
- **Drawing:** only pages within one turn are drawn ahead, and far ones are deleted.
- **Narration:** the audio's `ended` event turns the page, and the voice waits for it to land. If a sentence runs over a page, the audio's position turns it.
- **Keyboards and screen readers:** the canvas is hidden from them. `#story` holds the text of the pages on show as real, focusable sentences.
- **Less motion:** pages change at once, and the light stays still.
- **Fallback:** without WebGL2, in high-contrast mode, or if 3D stops, the plain reader appears at the same place. It lays the story out as a row of page-sized columns.

Place and highlights are saved in the browser under the book's ID, as sentence positions.

## Book data

The browser will keep each book as a title, language, reading place, chapters, paragraphs and marks. A paragraph holds its page, mood and sentences. Every feature uses the sentence ID, so the highlight, voice, notes and place stay together.

## Safety

- The key lives in `.env` or the host's settings, and only the server reads it.
- Logs hold an error's type and status, never the key or book text.
- Readers see plain messages, never raw errors.
- Unread text is removed in code before a question is sent.
- The same page pictures use the same job key, so sending them again should not start a second paid scan.
