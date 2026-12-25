# Approved design: values and layouts

This fills the "Still needed" list in `docs/design.md`. The approved look is the **Merged look**.

- `reader.png`: the reader in Evening lamp.
- `screens/*.dc.html`: source of the five approved screens. They are design files with `{{placeholders}}`, not runnable pages. Copy the inline styles and layout from them; do not ship them or load their `support.js`.

| File | Screen | Size designed at |
| --- | --- | --- |
| `MergedHome.dc.html` | Landing page | 1440 wide |
| `MergedAdd.dc.html` | Add a PDF | 1440 x 900 |
| `MergedReader.dc.html` | Reader | 1440 x 960 |
| `MergedPhone.dc.html` | Reader on a phone | 390 x 844 |
| `MergedListen.dc.html` | Eyes-free mode | 390 x 844 |

## The five lights

Page colours:

| Light | Paper | Ink | Sentence being read | Highlight pen |
| --- | --- | --- | --- | --- |
| Morning window | `#f7f0e1` | `#2b2520` | `#f2d98a` | `#b9cf95` |
| Afternoon shade | `#f1e6d2` | `#2b2520` | `#eacb7c` | `#b4c98c` |
| **Evening lamp** (default) | `#ebd7b4` | `#2e2218` | `#ddb45f` | `#a9c07c` |
| Candle | `#cfa873` | `#24170d` | `#e3be7a` | `#a3ad5f` |
| Moonlight | `#23262b` | `#d8cbb4` | `#5a4a2a` | `#35503f` |

Colours around the page:

| Light | Background | Text | Soft text | Lines | Card | Track | Room | Room blocks |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Morning window | `#f8f4e8` | `#171717` | `#4b4a45` | `#d9d3c0` | `#fffdf5` | `#d9d3c0` | `#f3e3ab` | `#f7cf5a` `#fbe08a` |
| Afternoon shade | `#f3f3ea` | `#171717` | `#4b4a45` | `#d3d6c8` | `#fbfaf2` | `#d3d6c8` | `#bfdccb` | `#8fc7a8` `#5fa886` |
| Evening lamp | `#f7efe2` | `#171717` | `#4d463c` | `#dccfb9` | `#fdf8ee` | `#dccfb9` | `#eebb8a` | `#ee9a5c` `#f2ac3f` |
| Candle | `#251613` | `#fbeedd` | `#dcc7b3` | `#4a302a` | `#32201b` | `#5b3f36` | `#5a211b` | `#8a2a1f` `#a8431f` |
| Moonlight | `#171523` | `#fbfcf7` | `#cfcedd` | `#34324a` | `#212030` | `#45435c` | `#171523` | `#212a45` `#1d4168` |

"Room" is the area behind the book. "Room blocks" are square tiles scattered near its left and right edges, never behind text.

Changing the light fades the page over 800 ms and everything else over 600 ms.

## Fixed colours

| Use | Value |
| --- | --- |
| Button you can press, chosen tab, word underline, focus outline | `#1a73e8` with white text |
| Current sentence in the progress bar, and Hold to speak | `#ffaf00` with `#171717` text |
| Landing page background, text, lines | `#fbfcf7`, `#171717`, `#dcdbd7` |
| Dark frame around the book | `#171523`, 11px |

White on the blue is 4.51:1, only just above the 4.5:1 rule, so do not lighten it.

## Type

| Use | Face | Size and line height |
| --- | --- | --- |
| Headings and the name Rebound | Host Grotesk 500 | Name 24px |
| Controls | Google Sans, then Mukta | 16 to 17px, weight 500 |
| Story | Tiro | 25px, line height 1.9 |
| Story size range | A- and A+ | 20 to 34px, in steps of 2 |
| Word in the help card | Tiro | 32px |

Store fonts in the repo with their licence files. If a font's licence is not confirmed, use Mukta, which is already here.

## Reader layout

```
+------------------------------------------------------------------+
| Rebound | Book title                          | Eyes-free mode   |  64px
+----------------------------------------------+-------------------+
|  room                                        | Word | This page  |
|   +------------------+------------------+    |      | Highlights |
|   |   left page      |   right page     |    |                   |
|   |                  |                  |    |  help card        |
|   |  1               |               2  |    |                   |
|   +------------------+------------------+    |  Highlight line   |
+----------------------------------------------+-------------------+
|   Previous page   [ Listen ]   =====o------   Next page          |
|   five lights                                 A-  A+             |
+------------------------------------------------------------------+
```

- Book area fills the width; the help panel is 360px. Book is at most 1040px wide and at least 610px tall.
- Page padding: 52px top, 24 to 50px sides, 64px bottom. Page number 20px from the bottom, on the outer edge.
- Each page darkens towards the spine: an 84px gradient from `rgba(30,18,6,.32)` to clear.
- Buttons are pills, 48px tall. Cards have a 1px line, 16px corners and 22px padding.
- The progress bar has one 48px-tall button per sentence. Its bar is 6px, and 12px for the current sentence.
- Under 1000px the help panel moves below the book. Under 820px one page shows at a time.

## Page turn

- Pages sit in `perspective: 2600px`. The turning page has a front and a back with `backface-visibility: hidden`, and turns on the spine.
- Forward: `rotateY(0)` to `rotateY(-180deg)`. Back is the reverse.
- 1000 ms, `cubic-bezier(.45,.05,.3,1)`.
- A shadow over the moving page rises to full at halfway and fades: `rgba(30,18,6,.12)` to `rgba(30,18,6,.42)`.
- With reduced motion, or under 820px, there is no 3D turn in this design. Use the short fade from `docs/design.md`.
- The design turns a flat page. Dragging and a curved page are PRD items and are not drawn here.

## Still open

- **Underline the spoken sentence.** `docs/design.md` says it is tinted and underlined, but the design only tints it. Add the underline, in the ink colour.
- **The recall questions screen** is not designed yet.
- Contrast of story text on paper was calculated as 7.9:1 or higher in all five lights, and 5.3:1 or higher on the sentence being read. On the highlight pen it is 5.5:1 or higher.
- Example text in the design is English only. Check Marathi and Hindi at 25px once real pages work.
