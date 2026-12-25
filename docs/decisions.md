# Decisions

Newest first. Add a row when a choice would be hard to guess from the code.

| Date | Decision | Why |
| --- | --- | --- |
| 25 Dec | A small online counter holds the daily limits, the one exception to "no database" | Vercel cannot remember what each visitor has used. It holds only counts |
| 25 Dec | If the counter fails, paid calls stop | A broken counter must not spend the credits; the sample still works |
| 25 Dec | A word no longer shows "why" | The reason was often weak or invented, and asking for it made the model get stuck |
| 25 Dec | Scans are read when the reader is close, not all at once | A 200-page scan would cost ₹100 before the first page is read |
| 25 Dec | In a book of mostly text, picture pages are not scanned unless asked | Covers and drawings would cost ₹0.50 each and give little text |
| 25 Dec | A file in the wrong language is refused | Every page would look damaged and be scanned for money |
| 25 Dec | The server's saved books were removed, with no way to import them | They were test books, and a text PDF opens again free |
| 25 Dec | Tapping a word shows its meaning and chooses its sentence; Listen starts there | One tap cannot do both without the voice starting when the reader wanted a meaning |
| 25 Dec | Under 1000px, help slides up from the bottom, not below the book | The answer stays in sight beside the word |
| 25 Dec | The reader is a 3D book drawn with WebGL2, without a library | It is the feel the project promises, and it adds nothing to install |
| 25 Dec | The plain reader stays as the fallback | Everyone can read, even where 3D cannot start |
| 25 Dec | Help uses `sarvam-105b-conversations`, not `sarvam-105b` | On 8 hard words, the second gave no clear gain; with low reasoning, 3 of 8 answers were unusable |
| 25 Dec | A word's translation comes from the chat model, not the translation service | It needs the sentence to pick the right sense |
| 25 Dec | Translation runs only when asked | It costs ₹2 per 1,000 characters, far more than an explanation |
| 25 Dec | Text taken in the browser is cleaned by our server through `/api/text` | Both ways of reading share one tested cleaner. |
| 25 Dec | Damaged text is scanned | A Marathi test PDF lost letters in PDF.js, though every remaining letter was Devanagari |
| 25 Dec | Books will live in the browser, not on the server | Better privacy, and it fits Vercel's 4.5 MB request limit |
| 25 Dec | PDF.js is copied into the repo | It works without a build step or an outside server |
| 25 Dec | Page pictures are joined into one PDF before scanning | One scan job numbers the pages in order |
| 25 Dec | Audio is named by its text, voice and model | A replay is free, and changed text gets new audio |
| 25 Dec | Plain HTML, CSS and JavaScript | One person, five days, nothing to build |
