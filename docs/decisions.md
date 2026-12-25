# Decisions

Newest first. Add a row when a choice would be hard to guess from the code.

| Date | Decision | Why |
| --- | --- | --- |
| 25 Dec | Text taken in the browser is cleaned by our server through `/api/text` | Both ways of reading share one tested cleaner. |
| 25 Dec | Damaged text is scanned | A Marathi test PDF lost letters in PDF.js, though every remaining letter was Devanagari |
| 25 Dec | Books will live in the browser, not on the server | Better privacy, and it fits Vercel's 4.5 MB request limit |
| 25 Dec | PDF.js is copied into the repo | It works without a build step or an outside server |
| 25 Dec | Page pictures are joined into one PDF before scanning | One scan job numbers the pages in order |
| 25 Dec | Raw scans are kept during testing | Cleaning can be improved without paying to scan again |
| 25 Dec | Audio is named by its text, voice and model | A replay is free, and changed text gets new audio |
| 25 Dec | Plain HTML, CSS and JavaScript | One person, five days, nothing to build |
