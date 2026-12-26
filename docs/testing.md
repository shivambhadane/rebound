# Testing

As of 25 Dec 2026, all 86 automated tests pass. They use simulated Sarvam replies and cost nothing.

## Run the tests

```sh
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/pytest
```

To test by hand, start the server with `REBOUND_TEST=1 .venv/bin/uvicorn app:app --reload` and open http://localhost:8000/test.

## What has been tried

| Check | Result |
| --- | --- |
| Real Sarvam scan | One 4-page English PDF was read; headers, footers and page numbers were removed |
| Real Sarvam narration | 9 sentences were narrated and saved |
| English PDF in the browser | 4 pages, 0.1 to 0.2 seconds each |
| Marathi PDF in the browser | Damaged text was found, and the page was marked for scanning |
| Help on the test page in Chrome | Words, phrases, sentences and paragraphs work, and answers are saved, with simulated replies |
| Real word meanings | 26 words and phrases in English, Hindi and Marathi were all answered: typically in 0.4 seconds, slowest 0.6 |
| Real English help with easy wording | 20 new words were all answered: typically in 0.5 seconds, slowest 2.1 |
| Real help after the 25 Dec changes | 37 of 37 words and phrases answered in English, Hindi and Marathi, slowest 0.7 seconds; summaries of 5 short stories covered the end as well as the start |
| Real page photos sent from the browser | One made-up page each in English, Hindi and Marathi: every word right, in 4 to 5 seconds. The Hindi title was lost because Sarvam joined it to the page header; fixed since, and tested without another scan |
| Real narration from the browser | Plays and moves on by itself in all three languages |
| Sample story's voice | 16 lines recorded; played in Chrome |
| Plain reader in Chrome, with 3D off | 27 checks pass with simulated replies: page turns, text size, word meanings, highlights, narration, original page, keyboard, errors and phone width |
| Opening files in the browser | 41 checks pass with simulated replies: text, scanned, mixed and Marathi PDFs, a photo at phone size, wrong files, no storage and paused calls |
| 265-page text PDF | Opened free in 2.7 seconds or less with other tests running; 5,620 sentences, 143 of them joined across pages, and no headers |
| 9-page scan | Read three pages at a time as they were reached; the voice crossed every scan without skipping, and nothing was paid for twice |
| 3D book in Chrome, on a laptop graphics chip | 25 checks pass with simulated replies, on desktop and at phone size; pages turn at 60 frames a second |
| Long Marathi page in the 3D book | All 51 sentences appear, including one of over 400 letters and a 90-letter word; the voice turned 3 pages without skipping or repeating |
| 200-page book in the 3D book | Opened in 1.4 seconds alone and 3.4 seconds with five other browser tests running; each turn takes about 9 ms of work |
| Text contrast in the 3D book | Measured on screenshots: nine tenths of the text is at least 5.2:1 in Candle and 6.2:1 or better in the other lights |
| Line and paragraph help, hearing answers, speed | 16 checks pass with simulated replies, on desktop and at phone size |
| Free books, no sign-in, many files at once | 20 checks pass on a public-style server: all six books open, listening and word help need no account, ten real PDFs were added together in 28 seconds, and one bad file does not stop the others |
| Library, notes and bookmarks in Chrome | 30 checks pass: statuses, time left, notes that stay with their lines after a new text size, keyboard, rename, remove, and phone size |
| Reset, and new versions, in Brave and Chrome | 15 checks pass: reset with and without notes, by keyboard and at phone width; a browser holding an old copy shows the new book after one refresh; a tab opened before a change loads itself again |
| Sign-in in Chrome | 20 checks pass with pretend Google answers: judge link, wrong code, Google success and failure, sign out, and a phone where the waiting book opens by itself |
| Landing page in Chrome | 16 checks pass: links, lights, steps, sample story, Back button, button sizes and phone width |
| Real pages: finding the words | On ten real PDFs (about 2,670 pages with text), 99.98% of the words of one book were found on the page and 100% in the other nine |
| Real pages: taps | 24 taps across two pages each found the word under the pointer |
| Real pages in Chrome | 21 checks pass: page order, cover, highlights, notes, voice, picture pages, large text and back, and phone size. The file and library checks pass in both views |
| Real pages: speed | A 768-page book opens in 0.8 seconds; pages turn at 60 frames a second, with 2 slow frames in 8 turns |
| Saved 4-page English book in the new reader | All 119 sentences are laid out, across 13 page turns; a turn starts in under 0.1 seconds |

Not tried yet: a real phone (only phone size and touch in Chrome), Safari, Firefox and a screen reader.

Not tried yet: photos taken with a phone, old printed books, old Hindi or Marathi fonts, real Google sign-in, and a real online counter for the limits.

## Known faults

- On scanned pages the voice plays, but the sentence is not marked on the page and words cannot be tapped. Large text does both.
- Numbered lists can split after the number.
- Help in Hindi for a Marathi book sometimes comes back partly in Marathi.
- The "simpler" word can be wrong. For कल meaning yesterday, it gave परसों.
- A summary can add a small feeling or detail the text does not say. One Marathi summary said the baker was "satisfied".

## Targets to measure

Leave a result blank until it is measured.

| Target | Result |
| --- | --- |
| A 200-page text PDF shows its first page in under 5 seconds | Passed on a laptop: 265 pages in 2.1 to 2.7 seconds, using a local server |
| 18 of 20 word meanings fit the sentence | English: passed, all 20 new words accepted by the owner. Hindi and Marathi: 20 new words were all answered, and need the owner to judge them |
| Word answers appear in under 4 seconds for 9 of 10 taps | 46 of 46, measured from the server to Sarvam and back; the browser and Vercel are not included |
| 9 of 10 spoken commands work in Hindi, Marathi and English | |
| 3 of 3 people finish the sample with the screen covered | |
| The sample opens in 10 runs out of 10 | |

Say "tested by blind readers" only if it happened.
