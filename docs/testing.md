# Testing

As of 25 Dec 2026, all 65 automated tests pass. They use simulated Sarvam replies and cost nothing.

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
| Real explanation, simplifying, summary and translation | One short sample of each worked, but the easy English summary had 4 sentences instead of 2 |
| Plain reader in Chrome, with 3D off | 29 checks pass with simulated replies: page turns, text size, word meanings, highlights, narration, original page, keyboard, errors and phone width |
| 3D book in Chrome, on a laptop graphics chip | 25 checks pass with simulated replies, on desktop and at phone size; pages turn at 60 frames a second |
| Long Marathi page in the 3D book | All 51 sentences appear, including one of over 400 letters and a 90-letter word; the voice turned 3 pages without skipping or repeating |
| 200-page book in the 3D book | Opened in 1.4 seconds alone and 3.4 seconds with five other browser tests running; each turn takes about 9 ms of work |
| Text contrast in the 3D book | Measured on screenshots: nine tenths of the text is at least 5.2:1 in Candle and 6.2:1 or better in the other lights |
| Landing page in Chrome | 14 checks pass: links, lights, steps, sample story, Back button, button sizes and phone width |
| Saved 4-page English book in the new reader | All 119 sentences are laid out, across 13 page turns; a turn starts in under 0.1 seconds |

Not tried yet: a real phone (only phone size and touch in Chrome), Safari, Firefox and a screen reader.

Not tried with real Sarvam calls yet: Marathi or Hindi pages, photos, and page pictures sent from the browser.

## Known faults

- Numbered lists can split after the number.
- A sentence that crosses two pages is read as two parts.
- Help in Hindi for a Marathi book sometimes comes back partly in Marathi.
- The "simpler" word can be wrong. For कल meaning yesterday, it gave परसों.
- The reason given for a meaning can be weak, in the wrong language, or mention something the text does not say.
- An easy English summary can run past two sentences.

## Targets to measure

Leave a result blank until it is measured.

| Target | Result |
| --- | --- |
| A 200-page text PDF shows its first page in under 5 seconds | |
| 18 of 20 word meanings fit the sentence | English: passed, all 20 new words accepted by the owner. Hindi and Marathi: need new words, because the instructions were adjusted using the first set |
| Word answers appear in under 4 seconds for 9 of 10 taps | 46 of 46, measured from the server to Sarvam and back; the browser and Vercel are not included |
| 9 of 10 spoken commands work in Hindi, Marathi and English | |
| 3 of 3 people finish the sample with the screen covered | |
| The sample opens in 10 runs out of 10 | |

Say "tested by blind readers" only if it happened.
