# Architecture

The browser opens and keeps the book. A small FastAPI server holds the Sarvam key, makes the paid calls and stores nothing.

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
3. **Good text** goes to `/api/text`, 20 pages at a time with two neighbours on each side, so repeated headers can be spotted. This is free and never reaches Sarvam.
4. **Anything else** waits as an unread scan. When the reader is within two pages of it, up to three pages go to `/api/pages` as pictures, and Document AI reads them. Empty pages are never sent. In a book that is mostly text, a page with only a picture is not sent unless the reader asks.
5. Both ways use `text.py`, which removes headers, footers, footnotes and page numbers, then splits the sentences.

## What is built

| Part | Now | At release |
| --- | --- | --- |
| Opening a file, keeping books and audio | In the browser | The same |
| Sarvam products | Document AI, Bulbul, 105B and Translate | All six |
| Languages | Marathi, Hindi, English | 10 Indian languages and English |
| Web files | `static/` | `public/`, on Vercel |
| Sign-in | Built, switched off | Off; an upgrade for later |
| Limits on paid calls | Built, with a pretend counter in the tests | The same, with a real Upstash counter |

## API

| Method and path | Purpose | State |
| --- | --- | --- |
| `POST /api/text` | Clean text taken from a PDF, up to 24 pages | Built |
| `POST /api/pages` | Send up to 3 page pictures to be read | Built |
| `GET /api/pages/{job_id}` | Working, failed or the clean pages | Built |
| `POST /api/speech` | Audio for one sentence | Built |
| `POST /api/help` | Meaning of a word; explain, simplify or summarise a line, paragraph or page | Built; catch-up planned |
| `POST /api/translate` | Translate a sentence or paragraph | Built |
| `GET`, `POST`, `DELETE /api/session` | See, start or end a sign-in | Built |
| `POST /api/moods` | Mood of up to 10 paragraphs | Planned |
| `POST /api/voice` | A recording becomes a command or an answer | Planned |
| `POST /api/recall` | Create or check recall questions | Planned |

`/test` appears only when `REBOUND_TEST=1`. Keep it off on a public server.

## Help with words and text

`static/help.js` asks the questions and saves every answer in IndexedDB, so asking again is free. A word is sent with its sentence and paragraph only. When that is not enough, the answer is marked `unsure` and the reader sees "I can't tell from this page". 

- **Explain** sends only a little of the text before the line, and **simplify** sends the line alone, so an answer cannot run on into the rest of the story.
- **Summaries** are asked for as a start, a middle and an end, so the end is not lost.
- An answer that cannot be used is asked for once more, with more freedom.

## Library and notes

`static/shelves.js` draws the library. For each book, `localStorage` holds the reader's place, highlights, bookmarks, notes, the share read, the letters left, and whether it is finished.

- **New versions:** `index.html` gives every file a version number, through an import map for the scripts. Raise it with each change, or a browser may keep an old copy for hours. A tab opened before a change loads itself again when a book or the library is opened.
- **Notes and bookmarks** are tied to the first line of a page, not to a page number, because page numbers change with the text size.
- **Status** follows from the place: past the first line is Reading, and arriving at the last line is Finished. The reader can change Finished by hand.
- **Covers** are small pictures of page 1, kept in IndexedDB with the narration. The empty edge around a printed cover is cut off. Books whose first page is text get a cloth cover.

The books that come with Rebound are ready-made JSON in `static/books/`, listed in `index.json`. They need no upload and no scan, and only the reader's place and notes are saved for them.

## Sign-in (on hold)

Off until `JUDGE_CODE` or `GOOGLE_CLIENT_ID` is set. While it is off, visitors are told apart by a scrambled form of their address, and nothing is held back for judges. When it is on:

`paid()` in `app.py` refuses a paid call on a public server unless `access.py` finds a valid cookie. The page then opens the sign-in window (`static/entry.js`).

- **Judges** send the code from their private link. It sits after `#`, so it never reaches the server's logs, and it is removed from the address at once.
- **Readers** press Google's own button. The server checks Google's signed answer and keeps only a scrambled form of the account number.
- **The cookie** is signed with a secret made from the Sarvam key, hidden from scripts and sent only to `/api`. There is no user list, so nothing has to be stored or deleted.

## Limits

`limits.py` counts before every paid call and gives the count back if the call fails. A public server counts in Upstash Redis, because each request may reach a new copy of the app. If the counter is missing or does not answer, no paid call is made. Visitors are told apart by a code made from their address, the day and a secret, so the address is not stored. With sign-in on, the code comes from the sign-in, and readers stop at 60% of the day's money to leave some for judges. A laptop counts in memory, and only the daily total applies.

## The book

`static/book.js` draws the real book with WebGL2: a cover, paper that bends, a desk and five lights. It began as `design/rebound-real-book.html`. `app.js` gives it the sentences; it reports page turns and taps.

- **Real pages:** an added book shows the PDF's own pages. PDF.js draws each page near the reader, and it is printed on the paper unchanged. If page 1 is a picture it becomes the front cover. The book's shape comes from a page in the middle of the PDF, and its thickness from the number of pages. Printed page numbers decide which pages go on the right.
- **Words on real pages:** `letters.js` matches the letters of each sentence to the letters PDF.js reports, so taps, highlights and the voice work on the page itself. Scans have no letters to match, so there only listening and help from the keyboard work; Large text does the rest.
- **Large text:** the story set in type, for free books and for readers who ask for it.
- **Splitting (large text):** each word is measured once, then the whole book is split with arithmetic. A new text size splits it again and returns to the same sentence. A sentence moves whole to the next page when that leaves a gap of under three lines; otherwise it runs on.
- **Drawing:** only pages within one turn are drawn ahead, and far ones are deleted.
- **Narration:** the audio's `ended` event turns the page, and the voice waits for it to land. If a sentence runs over a page, the audio's position turns it.
- **Keyboards and screen readers:** the canvas is hidden from them. `#story` holds the text of the pages on show as real, focusable sentences.
- **Less motion:** pages change at once, and the light stays still.
- **Fallback:** without WebGL2, in high-contrast mode, or if 3D stops, the plain reader appears at the same place. It lays the story out as a row of page-sized columns.

## Book data

`static/library.js` keeps three stores in IndexedDB: books, files and clips. If the browser refuses, the book lasts until the page is closed, and the reader is told.

- **Book:** ID, title, language and pages. Each page has a number, a state (`read`, `scan`, `picture`, `blank` or `failed`) and its paragraphs. The ID comes from the file's contents and language, so adding the same file again opens the same book.
- **Sentences:** `compose()` in `static/shelf.js` turns the pages into one list and joins a sentence that runs across two pages. A sentence's key is its page and its number there. Places and highlights are saved by key, so they stay right when scans arrive in the middle.
- **Scans in progress:** the job is saved with the book, so closing the page does not pay twice.
- **Clips:** named by their text, language and voice version. Raise `VOICE` when a voice changes.

## Safety

- The key lives in `.env` or the host's settings, and only the server reads it.
- Logs hold an error's type and status, never the key or book text.
- Readers see plain messages, never raw errors.
- Unread text is removed in code before a question is sent.
- The same page pictures use the same job key, so sending them again should not start a second paid scan.
