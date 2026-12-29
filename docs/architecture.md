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
| Sarvam products | All six | The same |
| Languages | 10 Indian languages and English | The same |
| Web files | `public/`, served by the app on a laptop | `public/`, served by Vercel itself |
| Sign-in | Built, switched off | Off; an upgrade for later |
| Limits on paid calls | Built, with an Upstash counter on the public site | The same |

## API

| Method and path | Purpose | State |
| --- | --- | --- |
| `POST /api/text` | Clean text taken from a PDF, up to 24 pages | Built |
| `POST /api/pages` | Send up to 3 page pictures to be read | Built |
| `GET /api/pages/{job_id}` | Working, failed or the clean pages | Built |
| `POST /api/speech` | Audio for one sentence | Built |
| `POST /api/help` | Meaning of a word; explain, simplify or summarise a line, paragraph or page | Built |
| `POST /api/translate` | Translate a sentence or paragraph | Built |
| `GET`, `POST`, `DELETE /api/session` | See, start or end a sign-in | Built |
| `POST /api/recap` | The story so far, in up to five points | Built |
| `POST /api/ask` | Answer a question, and name the line that shows it | Built |
| `POST /api/recall`, `/api/recall/check` | Three questions; yes, partly or not yet | Built |
| `POST /api/moods` | Mood of up to 10 paragraphs | Built |
| `POST /api/voice` | A recording becomes `{ heard, language, command }`, with `pen` or `into` when a colour or a language was named | Built |

`/test` appears only when `REBOUND_TEST=1`. Keep it off on a public server.

## Help with words and text

`public/help.js` asks the questions and saves every answer in IndexedDB, so asking again is free. A word is sent with its sentence and paragraph only. When that is not enough, the answer is marked `unsure` and the reader sees "I can't tell from this page". 

- **Explain** sends only a little of the text before the line, and **simplify** sends the line alone, so an answer cannot run on into the rest of the story.
- **Summaries** are asked for as a start, a middle and an end, so the end is not lost.
- An answer that cannot be used is asked for once more, with more freedom.

## Which Sarvam service does what

| Service | Job |
| --- | --- |
| Document AI | Reads scans and photos, with the place of each block |
| Bulbul v4 Flash | The storyteller, one voice for each language |
| 105B | Meanings, explanations, summaries, catch-up, questions and recall |
| Prism | Quick choices: which command was spoken, the mood of a paragraph, whether a recalled answer is right |
| Saaras v4 | Writes down what the reader says, in any of the 11 languages |
| Translate | Lines and paragraphs, when the reader asks |

Every call to Sarvam's chat, choice, speech-writing and translation services gives up after 8 seconds and is tried once more (`PATIENCE` in `sarvam.py`), so a slow service cannot hold the reader for a minute.

The sample story carries its own answers in `public/sample/help.json`, so it never waits and never counts against a limit. They were made with Sarvam, then read and corrected by hand. Keys are built by `nameOf()` in `public/help.js`; a text or language that is not in the file is asked for as usual. If the sample's text changes, make this file again.

## The rebound

`public/rebound.js` draws the question card, and `app.js` hands it what it may do.

1. When a book opens at its fifth line or later, and was last open at least 20 minutes ago, `oneQuestion()` in `public/story.js` asks for questions about the pages already read. The sample asks every time.
2. A line that is not on the open pages is chosen, so there is something to turn back to. If there is none, nothing is asked.
3. The card appears only if nothing else is open or playing. If the reader is already doing something, the keyboard stays where it is and the question is announced.
4. Prism compares the answer with the right one: yes, partly or not yet. If that fails, the line itself is shown.
5. For anything but yes, `reader.jump()` turns the pages and lights the line. "Back to page" returns to where the reader was.

## Questions without spoilers

`public/story.js` decides what may be sent. The last line counted as read is the last one on the open pages, or in eyes-free mode the line the voice has reached. `readSoFar()` cuts everything after it, then picks up to 12,000 letters: the newest lines, and older ones that share a word with the question. The server never sees the rest, so no wording of a question can bring it out. The answer names a line, which is shown as a link. If the lines do not hold the answer, the reader is told so.

## Eyes-free mode and the voice

`public/listen.js` covers the screen with one large button and a row of small ones. `app.js` hands it the moves it may make.

1. The reader holds the button or V. The browser records up to 25 seconds and measures how loud it was.
2. A silent recording stops here. Sarvam once turned silence into a word that nobody said.
3. `/api/voice` sends the rest to Saaras, then asks Prism which of 28 things was meant. Everyday sayings such as "What does this mean?" are matched directly (`SAYINGS` in `sarvam.py`) and need no call. A command that changes something needs a certainty of 0.6. Answers need less, because they change nothing.
4. The page does it, or sends the question to `/api/ask`. The answer is spoken, and the story goes on.

The **Ask** button needs one press: the recording ends when the reader is quiet, because a screen reader keeps holding and swiping for itself. If nobody spoke, nothing is sent. Any other key or button lets the microphone go without sending.

**The rebound by voice:** `quiz()` asks when eyes-free mode opens after a break, or when the reader says "test my memory", presses T or **Test me**. It listens for the answer. `judge()` turns to a forgotten line, reads it in the storyteller's voice, then goes back to the reader's own place.

Short tones mark listening, heard, thinking, done and the ends of the book. Messages use the device's voice when it has one, because that is free and quick, or else the storyteller's.

**Moods:** as the storyteller reads, Prism names the mood of the next paragraphs. This changes only the speed (by a few percent) and the length of the pauses. The sample book has its moods written in, and the device's voice has none.

**Device voice:** chosen under More, and used by itself when the day's limit is reached or the connection is lost.

## Library and notes

`public/shelves.js` draws the library. For each book, `localStorage` holds the reader's place, highlights, bookmarks, notes, the share read, the letters left, and whether it is finished.

- **New versions:** `index.html` gives every file a version number, through an import map for the scripts. Raise it with each change, or a browser may keep an old copy for hours. A tab opened before a change loads itself again when a book or the library is opened.
- **Notes, highlights and saved words** are tied to their line, and a bookmark to the first line of its page. Page numbers are never used, because they change with the text size.
- **Status** follows from the place: past the first line is Reading, and arriving at the last line is Finished. The reader can change Finished by hand.
- **Covers** are small pictures of page 1, kept in IndexedDB with the narration. The empty edge around a printed cover is cut off. Books whose first page is text get a cloth cover.

The books that come with Rebound are ready-made JSON in `public/books/`, listed in `index.json`. They need no upload and no scan, and only the reader's place and notes are saved for them.

## Sign-in (on hold)

Off until `JUDGE_CODE` or `GOOGLE_CLIENT_ID` is set. While it is off, visitors are told apart by a scrambled form of their address, and nothing is held back for judges. When it is on:

`paid()` in `app.py` refuses a paid call on a public server unless `access.py` finds a valid cookie. The page then opens the sign-in window (`public/entry.js`).

- **Judges** send the code from their private link. It sits after `#`, so it never reaches the server's logs, and it is removed from the address at once.
- **Readers** press Google's own button. The server checks Google's signed answer and keeps only a scrambled form of the account number.
- **The cookie** is signed with a secret made from the Sarvam key, hidden from scripts and sent only to `/api`. There is no user list, so nothing has to be stored or deleted.

## Release on Vercel

A push to `main` on GitHub releases the site. Vercel finds `app.py`, installs `requirements.txt` and runs it as one function in Mumbai, near most readers. It serves `public/` from its own network, so opening a page does not start the function. `vercel.json` sets the region, the longest a call may take, the files left out and two safety headers for `public/`. `.python-version` picks the same Python as the laptop.

The Sarvam key and the counter's address are in Vercel's settings. On Vercel the app knows it is public: `/test` stays off, the owner's `book/` folder is never offered, and no paid call is made without the counter.

## Limits

`limits.py` counts before every paid call and gives the count back if the call fails. A public server counts in Upstash Redis, because each request may reach a new copy of the app. If the counter is missing or does not answer, no paid call is made. Visitors are told apart by a code made from their address, the day and a secret, so the address is not stored. With sign-in on, the code comes from the sign-in, and readers stop at 60% of the day's money to leave some for judges. A laptop counts in memory, and only the daily total applies.

## The book

`public/book.js` draws the real book with WebGL2: a cover, paper that bends, a desk and five lights. It began as `design/rebound-real-book.html`. `app.js` gives it the sentences; it reports page turns and taps.

- **Real pages:** an added book shows the PDF's own pages. PDF.js draws each page near the reader, and it is printed on the paper unchanged. If page 1 is a picture it becomes the front cover. The book's shape comes from a page in the middle of the PDF, and its thickness from the number of pages. Printed page numbers decide which pages go on the right.
- **Words on real pages:** `letters.js` matches the letters of each sentence to the letters PDF.js reports, so taps, highlights and the voice work on the page itself. On a scan, Document AI gives the box and the printed lines of each block, and `scan.js` finds the words inside it from the rows of ink and the gaps between them. If that fails, listening and the keyboard still work, and Large text does the rest.
- **Large text:** the story set in type, for free books and for readers who ask for it.
- **Splitting (large text):** each word is measured once, then the whole book is split with arithmetic. A new text size splits it again and returns to the same sentence. A sentence moves whole to the next page when that leaves a gap of under three lines; otherwise it runs on.
- **Drawing:** only pages within one turn are drawn ahead, and far ones are deleted.
- **Narration:** the audio's `ended` event turns the page, and the voice waits for it to land. If a sentence runs over a page, the audio's position turns it.
- **Keyboards and screen readers:** the canvas is hidden from them. `#story` holds the text of the pages on show as real, focusable sentences.
- **Less motion:** pages change at once, and the light stays still.
- **Fallback:** without WebGL2, in high-contrast mode, or if 3D stops, the plain reader appears at the same place. It lays the story out as a row of page-sized columns.

## Book data

`public/library.js` keeps three stores in IndexedDB: books, files and clips. If the browser refuses, the book lasts until the page is closed, and the reader is told.

- **Book:** ID, title, language and pages. Each page has a number, a state (`read`, `scan`, `picture`, `blank` or `failed`) and its paragraphs. The ID comes from the file's contents and language, so adding the same file again opens the same book.
- **Sentences:** `compose()` in `public/shelf.js` turns the pages into one list and joins a sentence that runs across two pages. A sentence's key is its page and its number there. Places and highlights are saved by key, so they stay right when scans arrive in the middle.
- **Scans in progress:** the job is saved with the book, so closing the page does not pay twice.
- **Clips:** named by their text, language and voice version. Raise `VOICE` when a voice changes.

## Safety

- The key lives in `.env` or the host's settings, and only the server reads it.
- Logs hold an error's type and status, never the key or book text.
- Readers see plain messages, never raw errors.
- Unread text is removed in code before a question is sent.
- A recording is held in memory while it is written down, and never saved.
- The same page pictures use the same job key, so sending them again should not start a second paid scan.
