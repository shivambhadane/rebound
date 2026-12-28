# Design

A book you want to finish: real pages, warm light, and controls that stay out of the text.

The approved screens, colours and sizes are in [design/co/design-reference](design/co/design-reference/README.md). The landing, Add, waiting and Reader screens now use them. The colours are at the top of `public/style.css`.

## The look

| Part | Choice |
| --- | --- |
| Headings | Host Grotesk |
| Controls | Google Sans |
| Stories | A Tiro face; Noto Serif for Gujarati, Malayalam and Odia |
| Blue | A button you can press |
| Amber | The sentence being read now |
| Lights | Morning window, Afternoon shade, Evening lamp, Candle, Moonlight |

No paper is pure white, in any light. Real pages keep their own colours, and the light falls on them as on paper.

## Rules for every screen

- Text contrast is above 4.5:1 in all five lights.
- Buttons are at least 44 pixels.
- Colour is never the only sign. The spoken sentence is tinted and underlined.
- Everything works by keyboard, with a visible focus outline.
- Nothing moves by itself. Pages, light and controls stay still until the reader or the voice moves them.
- Page turns become a short fade when the device asks for less motion.
- Changing the text size keeps the reader on the same sentence.
- Help opens beside the word, not on another page.
- Every error says what to do next.

## Words we use

- Speak plainly: "This PDF is locked with a password. Save an unlocked copy and try that."
- Recall answers begin "Yes", "Partly" or "Not yet", and never give a mark.
- When unsure, the app says "I can't tell from this page".

## Screens

- [x] Add a book
- [x] Progress and failure
- [x] Reader: a real 3D book on a desk, one page at a time on a phone
- [x] Page turn, with buttons, keys, dragging and swiping
- [x] The PDF's own pages in the book, with its own cover, shape and thickness
- [x] Five lights, and a large-text view with a text size
- [x] Help for a word and the pages on show
- [x] Highlights
- [x] Clean page beside its original
- [x] Help for a line or paragraph, and the language of the help
- [x] Landing page
- [x] Sample story to read and hear
- [x] Sign-in window for judges and readers (switched off)
- [x] Free books in the library from the first visit
- [x] Library: statuses, time left, and all notes in one place. It runs from edge to edge, in lined cells like the landing page, and the last row is filled by "Add another book"
- [x] A small menu beside the word, with four highlighters that each have a name and a sign
- [x] Ribbon bookmarks in four colours, and a note on any line
- [x] Four tabs beside the book: Word, Story, Find and Notes
- [x] Full screen: only the book, with a column of tools in the bottom corner that the reader can hide. On a phone the tools start hidden and open below the page
- [x] Eyes-free screen
- [x] Saved words, in the Notes list
- [x] Catch-up, questions about the story and recall questions, in the Story tab
- [x] The rebound: a card over the bottom of the page, or the top when it would cover the lit line

The reader now follows [design/rebound-real-book.html](design/rebound-real-book.html). It replaces the flat page turn and the framed book in the design README. The framed book is still used when 3D cannot start.

## Where the app differs from the pictures

| Change | Why |
| --- | --- |
| The spoken sentence is also underlined | Colour is never the only sign |
| Phones have round page buttons and a Help button | The picture had no way to turn a page or open help |
| "Original" is in the header only in large text | The real pages are the original |
| The desk is plain wood, with no pencil, and the camera is nearly above the book | The first version looked like a toy and bent the page out of shape |
| On short laptop screens the book is 420px tall at least, not 610px | The controls stay close to the page |
| A tap on a word opens a small menu, not the meaning at once | One tap now leads to four things, and the page stays in view |
