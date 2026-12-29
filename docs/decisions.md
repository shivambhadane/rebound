# Decisions

Newest first. Add a row when a choice would be hard to guess from the code.

| Date | Decision | Why |
| --- | --- | --- |
| 29 Dec | Eyes-free mode can be opened from the landing page, asks the memory question aloud, and its Ask button needs one press | The owner asked for a stronger way for blind readers. Opening it needed sight, and our main idea was missing there |
| 29 Dec | After a forgotten line is read aloud, the listener is taken back to their own place | Without a screen, "Back to page 4" is easy to miss, and being lost is worse than forgetting |
| 28 Dec | Nothing in the book moves by itself: no page lifts under the pointer, and the light does not drift or flicker | The owner found it distracting while reading |
| 28 Dec | A page turns in 0.85 seconds, not 1.15, and lands without a flutter | The same reason |
| 28 Dec | Full screen has its own tools in the corner, which press the buttons in the hidden bars | The bars slid over the page and cut it off. Each button still has one place in the code |
| 28 Dec | When a book is opened again, it asks one question and turns back to the forgotten line | It is what the name promises, and it helps a reader pick the story up again |
| 28 Dec | The question waits for 20 minutes away and a line on another page, and can be turned off | A question too soon, or about the open page, is only in the way |
| 28 Dec | The sample's answers are saved with it, after being read and corrected by hand | Nobody should wait or reach a limit on their first try. Some recorded answers were wrong |
| 28 Dec | A slow Sarvam call is given 8 seconds, then tried once more | A first answer once took 69 seconds |
| 28 Dec | Everyday sayings such as "What does this mean?" are matched in code | Prism took this one as a question about the story, and a full stop could change its choice |
| 28 Dec | Messages use `aria-live`, not `role="status"` | The Orca screen reader did not read the second |
| 28 Dec | Vercel serves `public/`; the app serves it only on a laptop | Pages, fonts and the sample load fast, and the function runs only for the API |
| 27 Dec | A silent recording is never sent | Sarvam turned silence into a Tamil "yes", and it costs money |
| 27 Dec | A spoken command must be sure before it changes anything; a question need not be | A wrong page turn confuses someone who cannot see it. A wrong answer changes nothing |
| 27 Dec | The sample book has fixed moods, and the device's voice has none | Both promise to cost nothing |
| 26 Dec | In eyes-free mode, a reader has read only as far as the voice | What is on the open page has not been heard yet, and could spoil the story |
| 26 Dec | A tap opens a small menu, not the meaning | The owner found highlights and notes hard to use, in a separate panel |
| 26 Dec | Each highlighter has a meaning and a sign, not only a colour | Readers who cannot tell the colours apart need them too, and so does the list of notes |
| 26 Dec | Notes belong to a line, not to a page | A note is about something. The page changes with the text size |
| 26 Dec | Moods change only speed and pauses | A new tone would mean paying for new audio, and the story should keep one storyteller |
| 26 Dec | Messages in eyes-free mode use the device's voice first | They must come at once and cost nothing |
| 26 Dec | Files carry a version number in their address | Brave kept an old copy of the book after a refresh, so the owner saw the old design |
| 26 Dec | Reset asks whether to keep the notes | Starting again is common, and losing notes by surprise is not acceptable |
| 26 Dec | An added book shows the PDF's own pages, not our setting of its text | A reader wants the book they added: its fonts, pictures and page order |
| 26 Dec | Large text stays, one button away | A small page is hard to read on a phone or with weak eyes, and scans can be tapped only there |
| 26 Dec | Odd printed numbers go on the right | That is how books are printed; without this, some books opened back to front |
| 26 Dec | Sign-in is on hold until after 29 December | Judges should get in at once; it can be switched on later with one setting |
| 26 Dec | The owner's PDFs in `book/` fill the library only on their own computer | They are in copyright, so they must never reach the public site |
| 26 Dec | Only out-of-copyright books come with Rebound | A public site may not share books that are still in copyright |
| 26 Dec | The library needs no sign-in, and notes stay in the browser | Reading free books should need no account, and the server stores no private notes |
| 26 Dec | A book's name comes from the title stored in the file, then from its first heading | The first large words were often the author or "Contents" |
| 25 Dec | Judges get a private link and readers use Google; both only when something costs money | Judges must not meet a sign-up form, and strangers must not spend the credits |
| 25 Dec | Google directly, without a sign-in company or a list of users | It is free, adds one library, and leaves nothing personal to look after |
| 25 Dec | Readers can use at most 60% of a day's money | A busy day must not lock the judges out |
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
