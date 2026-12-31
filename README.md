<p align="center">
  <img src="assets/logo.svg" alt="Rebound logo" width="420">
</p>

# Rebound

**Rebound turns your PDFs into real books. And when you forget something, the book turns back to it.**

Try it: **https://rebound-fawn.vercel.app** (no account needed)

Many of us read PDFs because we can't buy every book, but a PDF never feels like one, and it is easy to leave half-read. Rebound turns a PDF, scan or photo into a book with turning pages and five reading lights. You can tap a word for its meaning, ask the book a question without spoilers, listen to a storyteller, or use it without looking at the screen.

It works in English and 10 Indian languages: Bengali, Gujarati, Hindi, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil and Telugu. It is an entry for the Read More Books track of the Sarvam Year-End Hackathon.

## Judge it in 60 seconds

1. Open the [sample story](https://rebound-fawn.vercel.app/#sample) and turn a few pages.
2. Tap a word and choose **Meaning**.
3. Press **Listen**. The line being read lights up, and the pages turn by themselves.
4. Press the microphone and say “What does this mean?”, then “Highlight this in pink”.
5. Go to the **Library** and open the story again. It asks you one question. Answer wrongly, and the pages turn back to the line you forgot.
6. Add a PDF of your own.

To try it without a screen, press **Listen without looking** on the home page. Close your eyes, listen a little, then press T or **Test me**.

If the question does not appear, turn to the second page or later first, or press **Test my memory** in the Story tab.

## What Sarvam does here

| Product | What it does in Rebound | Code |
| --- | --- | --- |
| Document AI | Reads scans, photos and PDFs with damaged text | [`start_scan()`](sarvam.py#L93) |
| Bulbul v4 Flash | Reads the story aloud, with one voice for each language | [`speak()`](sarvam.py#L127) |
| Sarvam 105B | Explains words and lines, sums up, answers questions, and writes the memory questions | [`explain_word()`](sarvam.py#L263), [`ask()`](sarvam.py#L351), [`recall()`](sarvam.py#L362) |
| Prism | Decides which command was spoken, whether an answer was right, and the mood of a paragraph | [`command()`](sarvam.py#L455), [`check_recall()`](sarvam.py#L515), [`moods()`](sarvam.py#L502) |
| Saaras v4 | Writes down what you say | [`listen()`](sarvam.py#L378) |
| Sarvam Translate | Translates a line or a paragraph | [`translate()`](sarvam.py#L308) |

Two things are done in code and not left to a model: text you have not reached is removed before a question is sent (`readSoFar()` in [`public/story.js`](public/story.js)), and silence is never sent.

## Run it

You need Python 3.10 or newer and a [Sarvam API key](https://dashboard.sarvam.ai).

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp -n .env.example .env     # keeps an existing .env; then paste your key into it
.venv/bin/uvicorn app:app
```

Open http://localhost:8000.

On Linux or a Mac, `./run.sh` does all of this. `./run.sh 8001` uses another port, and `./run.sh test` runs the tests.

Scanning costs about ₹0.50 a page and narration about ₹2 per 1,000 characters. Each sentence is paid for once and then replayed from your browser. A question costs a few paise, typed or spoken.

## What works today

- Open the sample story or one of six free books without adding anything, and without an account.
- Add PDFs, JPGs or PNGs up to 100 MB each, many at once, with hundreds of pages. Text pages are free.
- Keep every book in your library: Reading, Not started and Finished, with how much is read and about how long is left. Rename a book, mark it finished, reset it to start again, or remove it.
- Tap any word for a small menu: Meaning, Listen, Note, and four highlighters. Yellow is important, green is "I like this", blue is a question and pink is "remember". Each has its own sign as well as its colour.
- Drag over any words to select them, then pick a colour, or ask for an explanation or a translation. On a phone, hold a finger on a word, then drag. The margins still turn the page.
- Pick up the highlighter to colour with every drag, or a whole line with one tap. Every change can be undone.
- Tap the microphone and speak in English or any of ten Indian languages: “What does this mean?”, “Highlight this in pink”, “Bookmark this line”, “Add a note”, “Translate this into Hindi”. The book lights the line it is about, answers aloud and listens again. Silence is never sent.
- Bookmark a page with a red, blue, green or gold ribbon. Write a note on any line. Save a word with its meaning. One Notes list holds them all, and the library lists them from every book.
- Read your own pages, exactly as they are in the PDF, in a 3D book with paper that bends. The first page becomes the cover, and the book takes the shape and thickness of yours. Turn pages with buttons, keys, dragging or swiping.
- Press Large text to read the same story in big, clean type, without headers and page numbers.
- Choose one of five lights. Your place, light and size are kept in this browser.
- See what a word means in its sentence. Explain, simplify or translate a line or a paragraph, or summarise the pages you can see, in any of the 11 languages, and hear the answer.
- Ask the book a question, typed or spoken. The answer comes only from the pages you have reached and shows the line it came from.
- Catch up on the story so far, or answer three small questions to help you remember it.
- **The rebound:** open a book again after 20 minutes or more, and it asks one question about what you read. Type or say the answer. If you forgot, the pages turn back to the line and light it, and you can listen from there or go back to your page. It can be turned off under More.
- Find words, open a chapter or go to a page, then go back to where you were.
- Fill the whole screen with the book. The tools wait in the corner, and can be hidden. Or zoom in on a page.
- Listen from any sentence, at 0.75 to 2 times the speed. The storyteller slows down in sad parts and speeds up in tense ones. The spoken sentence is tinted and underlined, on scans too, and the pages turn by themselves. A sleep timer can stop the story.
- Choose your device's own voice instead: it is free and may work offline.
- **Eyes-free mode** needs no screen. Tap to play or pause, swipe to move, and hold to speak: "Where am I?", "Explain this", "What has happened so far?" Every action also has a key and a button. Press **Ask** once and speak: it stops when you do. When you come back after a break, it asks one question aloud. If you forgot, it turns back, reads you the line, and returns to your place. Start it from the home page with **Listen without looking**, the first thing Tab or a screen reader reaches.

| Key | Action |
| --- | --- |
| ? | Show all the keys |
| Space | Start, pause or continue |
| F | Full screen |
| E | Eyes-free mode |
| T, in eyes-free mode | Test my memory |
| Hold V | Speak to the book |
| X, S, C | Explain the line, summarise the pages, catch me up |
| R, W | Repeat the sentence, say where I am |
| + and - | Read faster or slower |
| Left / Right, or Page Up / Page Down | Turn the page |
| Arrow keys, on a sentence | Move between sentences |
| Shift + arrow keys, on a sentence | Choose a word |
| M, on a sentence | Meaning of the chosen word |
| H, B, N | Highlight the line, bookmark the page, write a note on the line |
| G, U | Pick up the highlighter, undo the last change |
| Enter, on a sentence | Listen from there |

The single-letter keys can be turned off under More, for people whose screen reader or voice control uses them.

## Where your book goes

The file, its text and its narration stay in your browser. The server keeps nothing.

- **A page with real text** is read on your device, free. The server tidies the text and forgets it.
- **A scanned page, a photo, or text damaged by an old font** is sent to Sarvam as a picture, up to three pages at a time, as you reach it.
- **A line you ask to hear or explain** is sent to Sarvam once. The answer is then kept in your browser.
- **A question about the story** is sent with lines you have already reached. Later lines are left out before anything is sent.
- **While the story is read aloud**, its paragraphs are sent to find their mood. Turn off "Storyteller moods" under More to stop this.
- **What you say to the book** is recorded only while you hold the key or button, sent to Sarvam to be written down, and not kept by Rebound. Silence is not sent.

## Books that come with it

The library is never empty. It holds the sample story and six free books, all out of copyright in India: *As a Man Thinketh*, *How to Live on 24 Hours a Day*, *The Science of Getting Rich* and *The Prince* in English (Project Gutenberg), ईदगाह in Hindi and मनू बाबा in Marathi (Wikisource). They are in `public/books/`. Add only books that may be shared freely.

On your own computer, PDFs in a folder named `book/` join your library by themselves the first time you open it. The free books then stay out of the way, unless you have begun one. Git ignores that folder, and a public server never offers it.

## Sign-in (on hold)

Nobody signs in. The code is ready for later: on a public server, setting `JUDGE_CODE` (16 letters or more) or `GOOGLE_CLIENT_ID` turns it on for scans, new narration, word meanings and translation. Judges would then use a private link, `https://your-site/#judge=THE_CODE`, and everyone else Google. No name or email is stored.

## Spending limits

| Limit | Amount |
| --- | --- |
| Everyone together, each day | ₹100, or the amount in `REBOUND_DAY_RUPEES` |
| Each visitor (one internet address), each day, on a public server | 6 scanned pages, 15,000 letters of narration, 200 questions, 10,000 letters of translation, 10 minutes of speaking, 400 small choices (spoken commands, moods and checked answers) |

To stop every paid call, set `REBOUND_PAID=off`, or set the key `rebound:off` to `1` in the online counter, which works at once. A public server also needs that counter (Upstash Redis). Without it, no paid calls are made. The counter holds only daily numbers under a scrambled visitor code, for two days.

## Put it online with Vercel

1. In Vercel, choose **Add New > Project** and import this repository. Leave the settings as they are.
2. Under **Environment Variables**, add `SARVAM_API_KEY`. Then deploy.
3. Open the project's **Storage** tab, add **Upstash for Redis** and connect it to the project. This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
4. Under **Deployments**, redeploy the latest one, so that it can see the counter.

After that, every push to `main` goes live. Do not set `REBOUND_TEST` there.

## Known limits

- Some Hindi and Marathi PDFs give damaged text, so their pages are scanned and cost money.
- Numbered lists can split after the number.
- Sign-in is built but switched off, and has not been tried with real Google sign-in.
- Answers can be wrong. In a check of 10 summaries, 2 had a mistake about who did what. The book always shows the line, so you can see for yourself.
- The sample story's word and line help was made with Sarvam, then read and corrected by hand, and is saved with the story so that it is instant. In your own books, answers come straight from Sarvam.
- Every Sarvam service has been tried for real, but with little text: one voice, one page and one spoken question in each language, all made by a computer. Noisy rooms and real accents are untested. The automated tests use simulated replies.
- In eyes-free mode, the app's own messages are in English, and you leave the mode to choose another book. The story and the answers are in your languages.
- Rebound is built for blind readers, but none has tried it yet. It was checked with one screen reader (Orca, on Linux), in Firefox and in Safari's engine, but not on a real phone or in Safari itself.
- Clearing the browser's data removes your books and notes, and nothing moves between devices. Everyone who uses the same browser shares one library.
- People on the same office or college network share one visitor's daily limit.
- Time left is a guess from the length of the text, at about 170 words a minute.

## Files

| File | Job |
| --- | --- |
| `app.py` | Routes and validation |
| `access.py` | Sign-in, on hold |
| `limits.py` | Daily limits and the off switch for paid calls |
| `sarvam.py` | Every call to Sarvam |
| `text.py` | Page cleaning and sentence splitting |
| `testbench.py`, `testbench.html` | The backend test page |
| `public/library.js` | Keeps books, files and narration in the browser |
| `public/shelves.js` | The library screen |
| `public/shelf.js` | Turns a file into a book, and reads scans as they are needed |
| `public/book.js` | Draws the 3D book |
| `public/letters.js` | Finds each word on the picture of a page |
| `public/pdf.js` | Reads PDFs and photos in the browser (PDF.js, Apache 2.0) |
| `public/scan.js` | Finds each word on a scanned page |
| `public/menu.js` | The small menu beside a word, with highlighters and ribbons |
| `public/story.js` | Chapters, search, questions about the story |
| `public/listen.js` | Eyes-free mode, the microphone and the device's voice |
| `public/help.js` | Asks for help with words and text, and saves the answers |
| `public/rebound.js` | Asks one question when you come back, and turns the pages to the line you forgot |
| `public/entry.js` | The sign-in window |
| `public/home.js` | The steps shown on the landing page |
| `public/sample/`, `public/books/` | The sample story, with its voice and answers, and the free books |
| `public/` | The landing page and the reader |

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

Scanned pages, your spoken questions, and any text you ask to hear, explain or translate are sent to Sarvam. Add only books you have the right to use. Fonts are the Tiro family, Noto Serif (Gujarati, Malayalam and Odia), Mukta, Google Sans and Host Grotesk, under the SIL Open Font License in `public/fonts/`.
