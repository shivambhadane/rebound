# Testing

As of 25 Dec 2026, all 48 automated tests pass. They use simulated Sarvam replies and cost nothing.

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
| Reader screen in Chrome | Keyboard, narration, original page and errors work, with simulated replies |

Not tried with real Sarvam calls yet: Marathi or Hindi pages, photos, and page pictures sent from the browser.

## Known faults

- Numbered lists can split after the number.
- A sentence that crosses two pages is read as two parts.

## Targets to measure

Leave a result blank until it is measured.

| Target | Result |
| --- | --- |
| A 200-page text PDF shows its first page in under 5 seconds | |
| 18 of 20 word meanings fit the sentence | |
| Word answers appear in under 4 seconds for 9 of 10 taps | |
| 9 of 10 spoken commands work in Hindi, Marathi and English | |
| 3 of 3 people finish the sample with the screen covered | |
| The sample opens in 10 runs out of 10 | |

Say "tested by blind readers" only if it happened.
