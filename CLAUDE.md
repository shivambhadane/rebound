# Rebound

Turns a scan of a Marathi, Hindi or English book page into a clean page to read and hear. Solo hackathon entry; submit by 6 PM on 29 Dec 2026, with no new features after 28 Dec. Setup and file list: `README.md`. Architecture, design, decisions and testing: `docs/`. Update the matching document when something changes.

## Commands

- Run: `.venv/bin/uvicorn app:app --reload` (one process only; locks are in memory)
- Test: `.venv/bin/pytest`
- Backend test page at `/test`: `REBOUND_TEST=1 .venv/bin/uvicorn app:app --reload`. Never set this on a public server.

## Scope

- The release goes to Vercel: the browser opens and keeps books (PDF.js, IndexedDB); the server holds the key and stores nothing.
- The browser half is done: `static/library.js` stores books, files and narration, and `static/shelf.js` reads them. Never save a book on the server. Move `static/` to `public/` before the first Vercel release.
- The book follows `docs/design/rebound-real-book.html` and lives in `static/book.js`; the other screens follow `docs/design/co/design-reference/`. Do not rework `static/index.html`, `style.css` or `app.js` without being asked.
- Raise every `v` in `static/index.html` when a file in `static/` changes, and add new script files to its import map. Otherwise browsers can keep running an old copy.
- Plain HTML, CSS and JavaScript. No build step, framework or database; the one exception is the online counter in `limits.py`. PDF.js is copied into `static/vendor/`.
- An added book shows the PDF's own pages, one for one. Never re-set, crop or reorder them; `static/letters.js` finds the words on them. Large text is the reader's choice, and the free books always use it.
- The library is `static/shelves.js`; notes and bookmarks are in `static/app.js`, tied to a line's key and never to a page number.
- Books in `static/books/` must be out of copyright. Never publish the owner's own books.
- Never commit anything from `testingbooks/` or `book/`.

## Rules

- Only `sarvam.py` calls Sarvam. Check request shapes against the installed SDK (`sarvamai==0.1.52`), not memory.
- Real Sarvam calls spend the owner's credits. Tests use simulated replies; ask before making a paid call.
- The key lives in `.env` only, never in `.env.example`. Never log the key or book text.
- Reader-facing errors are plain words that say what to try next, never raw API errors.
- For questions about a story, remove unread text in code before the call. Do not rely on a prompt.
- Every paid call goes through `paid()` in `app.py`, which checks the sign-in on a public server and counts the call against the daily limits.
- Sign-in lives in `access.py` and is on hold: keep it off unless asked. Store no names or emails, and never commit or log the judge code.
- Audio is cached by text and voice. Never pay twice for the same sentence.
- Highlights, notes, progress and settings stay in the reader's browser.

## Interface

- Every feature works by keyboard and screen reader: visible focus, named controls, 4.5:1 text contrast, 44px targets, reduced motion respected.
- Never use colour alone to show state.
- Space plays and pauses, except when a button or link has focus.
- Colours are variables at the top of `static/style.css`. Stories use Tiro, controls Google Sans and headings Host Grotesk; Mukta covers Hindi and Marathi labels.

## Done means

Tests pass, and the change was tried in a browser by keyboard and at phone width.
