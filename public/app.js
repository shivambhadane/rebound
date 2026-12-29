import { judgeLink } from "./entry.js";
import * as helper from "./help.js";
import * as library from "./library.js";
import { SILENCE, createListening, deviceVoice, hushDevice, say, tone, utter } from "./listen.js";
import { PENS, RIBBONS, closeMenu, openMenu, swatches } from "./menu.js";
import { addOwnBooks, describe, showLibrary } from "./shelves.js";
import { AWAY, createRebound } from "./rebound.js";
import { chaptersOf, createStory } from "./story.js";
import { add, compose, fileOf, pagesOf, readScans, readyBook, request, send, wanted } from "./shelf.js";

const $ = (id) => document.getElementById(id);

function announce(message) {
  $("announce").textContent = message;
}

function show(view) {
  for (const id of ["home", "add", "library", "wait", "reader"]) $(id).hidden = id !== view;
}

const { remember, recall } = library;

function make(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

const audio = new Audio();
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const narrow = matchMedia("(max-width: 820px)");

/* --- Add a book --- */

$("file").addEventListener("change", () => {
  $("add-error").textContent = "";
});
for (const type of ["dragenter", "dragover"]) $("drop").addEventListener(type, () => $("drop").classList.add("over"));
for (const type of ["dragleave", "drop"]) $("drop").addEventListener(type, () => $("drop").classList.remove("over"));
$("drop").addEventListener("dragover", (event) => event.preventDefault());
$("drop").addEventListener("drop", (event) => {
  if (event.target === $("file") || !event.dataTransfer.files.length) return;
  event.preventDefault();
  $("file").files = event.dataTransfer.files;
  $("file").dispatchEvent(new Event("change"));
});

$("add-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const chosenFiles = [...$("file").files];
  $("add-error").textContent = chosenFiles.length ? "" : "Please choose a file first.";
  if (!chosenFiles.length) return;

  const thisVisit = visit;
  const language = new FormData(event.target).get("language");
  const many = chosenFiles.length > 1;
  const failed = [];
  let id;
  $("add-button").disabled = true;
  $("add-button").textContent = "Opening…";
  announce(many ? `Adding ${chosenFiles.length} books` : "Opening your file");
  for (const [index, file] of chosenFiles.entries()) {
    const which = many ? `Book ${index + 1} of ${chosenFiles.length}: ` : "";
    if (many) $("add-button").textContent = `${which}opening…`;
    try {
      id = await add(file, language, (done, total) => {
        $("add-button").textContent = `${which}${which ? "p" : "Opening p"}age ${done} of ${total}…`;
      });
    } catch (error) {
      failed.push(many ? `${file.name}: ${error.message}` : error.message);
    }
  }
  $("add-button").disabled = false;
  $("add-button").textContent = "Add to my library";
  if (failed.length) {
    const added = chosenFiles.length - failed.length;
    $("add-error").textContent = [added ? `${added} of ${chosenFiles.length} books were added.` : "", ...failed].filter(Boolean).join("\n");
  } else {
    event.target.reset();
  }
  if (thisVisit !== visit) return $("library").hidden ? undefined : showLibrary(); // They went elsewhere.
  if (!failed.length) location.hash = many ? "library" : id;
});

/* --- Open a book --- */

let book = null;
let visit = 0; // Changes on every navigation, so late answers are ignored.

function showWaiting(title, detail, failed) {
  if ($("wait").hidden || $("wait-title").textContent !== title) {
    show("wait");
    $("wait-title").textContent = title;
    $("wait-title").focus();
  }
  if ($("wait-text").textContent !== detail) {
    $("wait-text").textContent = detail;
    announce(detail);
  }
  $("wait-library").hidden = !failed;
  $("wait-bar").hidden = $("wait-again").hidden = false;
  (failed ? $("wait-bar") : $("wait-again")).hidden = true;
}

/** Show the landing page or the Add screen, and put a screen reader at its heading. */
function showPlain(view, section) {
  const moved = [...document.querySelectorAll("#add, #library, #wait, #reader, #home")].some((other) => other.id !== view && !other.hidden);
  show(view);
  const part = section ? $(section) : null;
  if (part) return part.scrollIntoView();
  if (moved) {
    scrollTo(0, 0);
    $(view).querySelector("h1").focus({ preventScroll: true });
  }
}

async function openBook() {
  // A link from the library's notes ends with the line to open: #book@12.3
  const [id, line] = decodeURIComponent(location.hash.slice(1)).split("@");
  const thisVisit = ++visit;
  stop();
  finishTurn();
  closeMenu();
  if ($("more").open) $("more").close();
  if (ears.isOpen()) ears.close();
  setWhole(false);
  setSleep("");
  paper?.close();
  book = null;
  document.title = "Rebound";
  if (id.startsWith("judge=")) {
    showPlain("home");
    return judgeLink(id.slice(6));
  }
  if (id === "add" || !id) addOwnBooks(); // Ready before the library is opened.
  if (id === "add") return showPlain("add");
  if (id === "library") {
    document.title = "Your library · Rebound";
    await showLibrary();
    return thisVisit === visit && showPlain("library");
  }
  if (!id || $("home").querySelector(`section[id="${CSS.escape(id)}"]`)) return showPlain("home", id);

  let found;
  try {
    // Only books that were added have an id like this, so they open even when the network is down.
    found = id.startsWith("book-") ? await library.get(id) : (await readyBook(id)) || (await library.get(id));
  } catch (error) {
    if (thisVisit === visit) showWaiting("This book did not open", error.message, true);
    return;
  }
  if (thisVisit !== visit) return;
  if (!found && id.startsWith("book-")) {
    showWaiting("Looking for this book", "It is not in this browser yet.", false);
    await addOwnBooks();
    found = await library.get(id);
    if (thisVisit !== visit) return;
  }
  if (!found) {
    return showWaiting("This book is not in this browser", "Books stay in the browser where they were added. Add the file again to read it here.", true);
  }
  if (!found.ready) {
    found.opened = Date.now();
    library.save(found);
    // A scanned book opens once its first words are read.
    for (let tries = 0; !compose(found).sentences.length; tries++) {
      const next = tries < 3 ? wanted(found, 0, found.pages.length) : [];
      if (!next.length) return showWaiting("No text was found", "Try a clearer, straighter photo in good light, or another copy.", true);
      showWaiting(found.pages.length === 1 ? "Reading your page" : "Reading your first pages", "This usually takes a few seconds.", false);
      try {
        await readScans(found, next);
      } catch (error) {
        if (thisVisit === visit) showWaiting("This one did not work", error.message, true);
        return;
      }
      if (thisVisit !== visit) return;
    }
  }
  if (line) history.replaceState(null, "", `#${id}`); // A reload should open the reader's own place.
  startReading(found, line);
}
/** Has Rebound changed since this tab was opened? Then load it again, so old and new parts never mix. */
const pageMark = () => fetch("./", { method: "HEAD" }).then(({ headers }) => headers.get("etag")).catch(() => null);
const openedWith = pageMark();
addEventListener("hashchange", async () => {
  openBook();
  if ($("add-button").disabled) return; // Files are being added.
  const [then, now] = [await openedWith, await pageMark()];
  if (then && now && then !== now) location.reload();
});
addEventListener("rebound-signed-in", () => {
  scanAgain = 0;
  $("audio-message").textContent = "";
  if (!$("wait").hidden) return openBook();
  if (!book) return;
  notice("");
  readAhead();
});

/* --- The book --- */

let sentences = []; // Every sentence in the book: { key, text, paragraph, source, block, span, leaf, end }
let blocks = []; // Every title and paragraph: { kind, source, note, unread, first, count }
let current = -1; // Position in sentences.
let place = 0; // The sentence that says where the reader is.
let marks = new Map(); // The colour of each highlighted position.
let spans = new Map(); // The parts of it that are highlighted, as [from, to] letters. Without one, the whole line is.
let selected = null; // The words the reader has selected: { from: { i, at }, to: { i, at } }, by position and letter.
let undo = []; // What the reader kept before each change, newest last.
let bookmarks = new Map(); // The ribbon on each bookmarked page, by the key of its first line, so a new text size does not move it.
let notes = {}; // The reader's own words, by the key of their line.
let savedWords = []; // { word, key, meaning, language }
let outline = []; // The chapters a PDF lists.
let chapters = []; // { title, position, page }
let done = false;
let opened = 0;
let ended = null; // Was the last line on show? null until the first page arrives.
let places = new Map(); // Position of each key.
let letters = 0; // In the whole book. Each sentence's "at" is the letters before it.

// There are two views of the book. The real book (book.js) draws paper, and #story holds only the
// text of the pages on show, for keyboards and screen readers. When 3D cannot start, the plain
// reader shows #story itself: the whole story in one row of columns, each a leaf wide.
let paper = null; // The real book, or null for the plain reader.
let ownPages = null; // The file's own pages, shown exactly as they are. Null shows the story in large type.
let leaf = 0; // Plain reader: the first leaf on show.
let leaves = 1;
let leafWidth = 0;
const across = () => ($("book").classList.contains("single") ? 1 : 2);
const total = () => (paper ? paper.total() : leaves);
const visible = () => (paper ? paper.visible() : [leaf, leaf + 1].slice(0, across()).filter((number) => number < leaves));
const startsHere = (position) => visible().includes(sentences[position]?.leaf);
const onShow = (position) => visible().some((number) => sentences[position]?.leaf <= number && sentences[position].end >= number);

/** Turn the book's pages into sentences, and measure them. */
function setText(from) {
  ({ sentences, blocks } = compose(from));
  places = new Map();
  const pages = from.pages.map(() => 0);
  sentences.forEach((sentence, position) => {
    for (const key of [sentence.key, sentence.also]) if (key && !places.has(key)) places.set(key, position);
    sentence.at = pages[sentence.source]; // Within its page, for now.
    pages[sentence.source] += sentence.text.length;
  });
  // A page still to be read is probably as long as the others.
  const known = pages.filter(Boolean);
  const usual = known.reduce((sum, size) => sum + size, 0) / (known.length || 1);
  letters = 0;
  const before = pages.map((size, index) => {
    const start = letters;
    letters += from.pages[index].state === "scan" ? usual : size;
    return start;
  });
  for (const sentence of sentences) sentence.at += before[sentence.source];
  chapters = chaptersOf(sentences, blocks, outline);
}

/** The chapter the reader is in, or undefined. */
const chapterAt = (position) => chapters.findLast((chapter) => chapter.position <= position);

/** Minutes left in this chapter at the usual pace, in words. */
function chapterLeft() {
  if (chapters.length < 2 || !chapterAt(place)) return "";
  const next = chapters.find((chapter) => chapter.position > place);
  const left = (next ? sentences[next.position].at : letters) - sentences[place].at;
  const minutes = Math.max(1, Math.round(left / 1000));
  return `${minutes} min left in this chapter`;
}

let toAsk = false; // Is a question about the last visit still waiting?
let eyesNext = false; // The next book opens in eyes-free mode.
const ENOUGH = 4; // Lines read before there is something to forget.

async function startReading(found, line) {
  const thisVisit = visit;
  outline = [];
  rebound.close();
  setText(found);
  book = found;
  helper.useSaved(book.id === "sample" ? "sample/help.json" : "");
  document.title = `${book.title} · Rebound`;
  $("book-title").textContent = book.title;
  $("book-title").lang = $("story").lang = book.language;
  notice(book.loose ? "This browser would not save this book. It will be gone when you close this page." : "");
  $("reader").classList.toggle("ready", Boolean(found.ready));
  if (found.ready && !$("original").hidden) $("original-button").click();

  const kept = recall(book.id) || {};
  // Highlights and bookmarks saved before there were colours are yellow and red.
  marks = new Map((kept.marks || []).map((key) => [positionOf(key), kept.colours?.[key] || "yellow"]).filter(([position]) => sentences[position]));
  spans = new Map(Object.entries(kept.spans || {}).map(([key, parts]) => [positionOf(key), parts]).filter(([position]) => marks.has(position)));
  selected = null;
  undo = [];
  bookmarks = new Map((kept.bookmarks || []).map((key) => [key, kept.ribbons?.[key] || "red"]));
  notes = { ...kept.notes };
  savedWords = [...(kept.words || [])];
  moods.clear();
  cameFrom = null;
  $("go-back").hidden = true;
  writing = "";
  done = Boolean(kept.done);
  opened = Date.now();
  ended = null;
  current = -1;
  leaf = 0;
  chosen = null;
  place = positionOf(line) ?? positionOf(kept.place ?? 0) ?? 0;
  show("reader");
  showTab("word");
  await openPaper(place === 0 && !line);
  if (thisVisit !== visit) return;
  if (!paper) startPlain();
  scrollTo(0, 0);
  $("story").focus({ preventScroll: true });
  announce(`Your book is ready. ${whereAmI()} Press Space to listen.`);
  // The sample asks at once, so that anyone can try it.
  const since = book.id === "sample" ? 0 : kept.opened || 0;
  toAsk = settings.rebounds && !line && place >= ENOUGH && Date.now() - since >= AWAY;
  if (eyesNext) ears.open();
  else if (toAsk) rebound.welcome();
  eyesNext = false;
  if (found.ready) return;
  // The PDF's own list of chapters can come a moment later.
  const list = await fileOf(found.id).then((file) => file?.chapters()).catch(() => []);
  if (thisVisit !== visit || !list?.length) return;
  outline = list;
  chapters = chaptersOf(sentences, blocks, outline);
  keepPlace();
  if (tab === "find") showTab("find");
}

function notice(text) {
  $("book-notice").textContent = text;
  $("book-notice").hidden = !text;
}

/** Where a saved place or highlight is now. Older ones were saved as plain positions. */
function positionOf(key) {
  if (typeof key === "number") return sentences[key] ? key : undefined;
  return places.get(key);
}

let scanning = false;
let scanAgain = 0; // After a problem, wait until this time before trying by itself.

/** Read scanned pages that are on show or close ahead, then put them into the book. */
async function readAhead(forced) {
  if (scanning || !book || book.ready || (!forced && Date.now() < scanAgain)) return;
  const next = forced || wanted(book, ...pagesOnShow());
  if (!next.length) return;
  const mine = book;
  scanning = true;
  let trouble = "";
  try {
    await readScans(mine, next);
  } catch (error) {
    trouble = error.message;
    scanAgain = Date.now() + 30_000;
  }
  // Leave the page alone while it is moving.
  while (mine === book && paper?.busy()) await new Promise((done) => setTimeout(done, 150));
  scanning = false;
  if (mine !== book) return readAhead();
  notice(trouble);
  if (trouble) announce(trouble);
  if (trouble && listenOn) {
    stop();
    $("audio-message").textContent = trouble;
    aloud(trouble);
  }
  await refill();
  if (tab === "story") showTab("story");
}

/** Newly read pages change the list of sentences, so find the reader's place and highlights again. */
async function refill() {
  const keyOf = (position) => sentences[position]?.key;
  const at = pageOnShow();
  const onlyNote = visible().length && !sentences.some((_, position) => onShow(position));
  const [placeKey, currentKey, chosenKey] = [place, current, chosen?.position].map(keyOf);
  const markKeys = [...marks].map(([position, colour]) => [keyOf(position), colour, spans.get(position)]);
  const closed = Boolean(paper?.closed());
  setText(book);
  marks = new Map(markKeys.map(([key, colour]) => [positionOf(key), colour]).filter(([position]) => position !== undefined));
  spans = new Map(markKeys.map(([key, , parts]) => [positionOf(key), parts]).filter(([position, parts]) => position !== undefined && parts));
  selected = null;
  undo = []; // The positions it holds have moved.
  moods.clear();
  current = positionOf(currentKey) ?? -1;
  if (chosen) chosen.position = positionOf(chosenKey) ?? 0;
  place = positionOf(placeKey) ?? 0;
  if (onlyNote) {
    const fresh = sentences.findIndex(({ source }) => source >= at);
    if (fresh >= 0) place = fresh;
  }
  $("book-title").textContent = book.title;
  document.title = `${book.title} · Rebound`;
  if (paper) await fillPaper(closed);
  else startPlain();
  if (listenOn) listenAfterScan(positionOf(listenOn));
}

/** Put the story in the real book, if this browser can draw it. */
async function openPaper(closed) {
  // High-contrast modes replace colours, which a drawing cannot follow.
  if (matchMedia("(forced-colors: active)").matches) return;
  try {
    $("reader").classList.add("real");
    if (!paper) {
      const { createBook } = await import("./book.js");
      paper = createBook($("paper"), {
        change: arrive, tap: tapWord, miss: missed, hand: letGo, lost: losePaper, zoom: (step) => zoomBy(step),
        corner: (leaf, x, y) => ribbonMenu(leaf, { x, y }), range: (range, x, y) => chooseRange(range, { x, y }),
      });
    }
    if (!paper) return;
    paper.sound(settings.sound);
    paper.light(settings.light);
    paper.marker(marking);
    await fillPaper(closed);
  } catch (error) {
    console.error("The 3D book could not start:", error);
    paper = null;
  }
}

async function fillPaper(closed) {
  const mine = book;
  if (settings.view === "text" || book.ready) ownPages = null;
  else if (ownPages?.of !== book.id) {
    const pages = await pagesOf(book).catch(() => undefined);
    if (mine !== book) return;
    ownPages = pages ? { of: book.id, ...pages } : null;
  }
  showView();
  await paper.open({
    title: book.title, language: book.language, file: ownPages,
    blocks: blocks.map(({ kind, source, last, note, first, count }, index) => ({
      kind, source, last, index,
      sentences: note ? [{ position: null, text: note }]
        : sentences.slice(first, first + count).map(({ text, source: from, pieces }, s) => ({ position: first + s, text, source: from, pieces })),
    })),
  }, textSize(), place, closed);
  setZoom(ownPages ? zoom : 1);
  showKeepsakes();
}

/** Put highlights, notes and ribbons on the paper. */
function showKeepsakes() {
  paper?.keepsakes({
    marks, spans,
    notes: new Set(Object.keys(notes).map(positionOf).filter((position) => position !== undefined)),
    pages: [...bookmarks].map(([key, colour]) => [sentences[positionOf(key)]?.leaf, colour]).filter(([leaf]) => leaf !== undefined),
  });
  for (const span of $("story").querySelectorAll(".sentence")) dress(span);
}
/** Show and say what the reader did to a line. */
function dress(span) {
  const position = Number(span.dataset.position);
  const colour = marks.get(position);
  const parts = colour && spans.get(position);
  span.classList.toggle("marked", Boolean(colour));
  span.classList.toggle("in-part", Boolean(parts));
  for (const word of span.querySelectorAll(".word")) {
    const at = Number(word.dataset.start);
    const part = parts && parts.find(([from, to]) => at < to && at + word.textContent.length > from);
    word.classList.toggle("in", Boolean(part));
    word.classList.toggle("last", Boolean(part) && at + word.textContent.length >= part[1] - 1);
  }
  if (colour) span.dataset.pen = colour;
  else delete span.dataset.pen;
  const noted = Boolean(notes[sentences[position].key]);
  span.classList.toggle("noted", noted);
  const said = [colour && `${parts ? `Highlighted: “${markedText(position)}”` : "Highlighted"}, ${PENS[colour].name.toLowerCase()}`, noted && "Has a note"].filter(Boolean).join(". ");
  if (said) span.setAttribute("aria-description", said);
  else span.removeAttribute("aria-description");
}

/** The controls that go with the pages on show. */
function showView() {
  $("reader").classList.toggle("exact", Boolean(ownPages));
  if (ownPages && !$("original").hidden) $("original-button").click();
  for (const button of document.querySelectorAll(".view")) button.textContent = ownPages ? "Large text" : "Real pages";
}
for (const button of document.querySelectorAll(".view")) button.addEventListener("click", async () => {
  if ($("more").open) $("more").close();
  settings.view = ownPages ? "text" : "pages";
  remember("settings", settings);
  letGo();
  await fillPaper(false);
  announce(ownPages ? "Showing the book’s own pages" : settings.view === "text" ? "Showing the story in large text"
    : "The book’s file is no longer in this browser. Add it again to see its own pages.");
});

function startPlain() {
  ownPages = null;
  showView();
  $("reader").classList.remove("real");
  fillStory(blocks.keys(), () => true);
  layOut();
}

function losePaper() {
  paper = null;
  if (book) startPlain();
}

/** Put the keyboard on the reader's line. A line from another page is not there to hold it, so then the page itself does. */
function focusStory() {
  const line = sentences[anchor()]?.span;
  const to = line?.isConnected ? line : $("story");
  if (!to.hasAttribute("tabindex")) to.tabIndex = -1; // A line just made cannot take the keyboard yet. markCurrent() sets the rest.
  to.focus({ preventScroll: true });
}

/** Put blocks into #story, with only the sentences wanted. */
function fillStory(wantedBlocks, wanted) {
  const hadFocus = $("story").contains(document.activeElement);
  $("story").replaceChildren(...[...wantedBlocks].map((index) => {
    const { kind, source, first, count } = blocks[index];
    // The real page is already in front of the reader.
    const note = ownPages ? blocks[index].note?.replace(/ Press Original.*/, "") : blocks[index].note;
    const block = make(kind === "title" ? "h2" : "p", note, note ? "empty" : "");
    block.dataset.source = source;
    if (note) block.lang = "en";
    for (let position = first; position < first + count; position++) {
      if (!wanted(position)) continue;
      const span = sentences[position].span = make("span", "", "sentence");
      span.dataset.position = position;
      let start = 0;
      for (const { text, isWord } of helper.words(sentences[position].text, book.language)) {
        const piece = isWord ? make("span", text, "word") : text;
        if (isWord) piece.dataset.start = start;
        start += text.length;
        span.append(piece);
      }
      dress(span);
      block.append(span, " ");
    }
    return block;
  }));
  if (hadFocus) focusStory();
}

function keepPlace() {
  const at = place ? sentences[place]?.at ?? 0 : 0;
  const coloured = [...marks].map(([position, colour]) => [sentences[position].key, colour]);
  const kept = {
    spans: Object.fromEntries([...spans].map(([position, parts]) => [sentences[position].key, parts])),
    marks: coloured.map(([key]) => key), colours: Object.fromEntries(coloured), place: sentences[place]?.key ?? 0,
    bookmarks: [...bookmarks.keys()], ribbons: Object.fromEntries(bookmarks), notes, words: savedWords, share: letters ? at / letters : 0, left: Math.round(letters - at), done,
    opened,
  };
  $("book-left").textContent = [describe(kept), done ? "" : chapterLeft()].filter(Boolean).join(" · ");
  return remember(book.id, kept);
}

/** The reader's sentence, or the first one on show after a page turn. */
function anchor() {
  const [first] = visible();
  if (first === undefined || onShow(place)) return place;
  const next = sentences.findIndex((sentence) => sentence.leaf >= first);
  // One long sentence can fill the leaf, so none starts here.
  return next < 0 ? sentences.length - 1 : next;
}

const leafAt = (box) => Math.max(0, Math.floor((box.left - $("story").getBoundingClientRect().left + 1) / leafWidth));

/** Break the story into leaves for this screen and text size, keeping the reader's sentence on show. */
function layOut() {
  if (!book || $("reader").hidden) return;
  if (paper) return paper.layOut(textSize(), place);
  if ($("reader").classList.contains("real")) return; // The real book is still loading.
  finishTurn();
  const page = $("book");
  const story = $("story");
  const single = narrow.matches || !$("original").hidden;
  page.classList.toggle("single", single);
  leafWidth = Math.floor(page.clientWidth / (single ? 1 : 2));
  const pad = narrow.matches ? 28 : Math.round(Math.min(50, Math.max(24, innerWidth * 0.034)));
  const [top, bottom] = narrow.matches ? [26, 44] : [52, 64];
  page.style.setProperty("--pad", `${pad}px`);
  Object.assign(story.style, {
    left: `${pad}px`, top: `${top}px`, height: `${page.clientHeight - top - bottom}px`,
    width: `${leafWidth * across() - 2 * pad}px`, columnWidth: `${leafWidth - 2 * pad}px`, columnGap: `${2 * pad}px`,
    fontSize: `${textSize()}px`,
  });
  for (const sentence of sentences) {
    const boxes = sentence.span.getClientRects();
    sentence.leaf = leafAt(boxes[0]);
    sentence.end = leafAt(boxes[boxes.length - 1]);
  }
  leaves = leafAt([...story.lastElementChild.getClientRects()].at(-1)) + 1;
  showLeaf(sentences[place]?.leaf ?? 0);
}
const resized = new ResizeObserver(() => layOut());
resized.observe($("book"));
resized.observe($("paper"));
document.fonts.addEventListener("loadingdone", () => layOut());

function showLeaf(wanted) {
  leaf = Math.max(0, Math.min(wanted, leaves - 1));
  leaf -= leaf % across();
  $("story").style.transform = `translateX(${-leaf * leafWidth}px)`;
  $("number-left").textContent = across() === 1 ? `Page ${leaf + 1}` : leaf + 1;
  $("number-right").textContent = across() === 2 && leaf + 1 < leaves ? leaf + 2 : "";
  arrive();
}

/** New pages are on show, in either view. */
function arrive() {
  if (paper) {
    sentences.forEach((sentence, position) => Object.assign(sentence, paper.where(position)));
    const here = sentences.flatMap((_, position) => (onShow(position) ? [position] : []));
    place = anchor();
    const shown = new Set([...here.map((position) => sentences[position].block), ...paper.notes()]);
    fillStory([...shown].sort((a, b) => a - b), onShow);
    if (paper.closed()) $("story").append(make("p", `${book.title}. The book is closed. Open it, or press Space to listen.`));
  }
  place = anchor();
  const closed = Boolean(paper?.closed());
  for (const [name, direction] of [[".turn-back", -1], [".turn-on", 1]]) {
    for (const button of document.querySelectorAll(name)) button.setAttribute("aria-disabled", !canTurn(direction));
  }
  document.querySelector(".row .turn-on").textContent = closed ? "Open the book" : "Next page";
  document.querySelector("#phone-pages .turn-on").ariaLabel = closed ? "Open the book" : "Next page";
  showSteps();
  markCurrent();
  showOriginal();
  // A reader who is typing keeps their box.
  if (tab !== "word" && !$("help").contains(document.activeElement)) showTab(tab);
  showSigns();
  ears.update();
  // Reaching the last line finishes the book. Opening it there does not, and a book of one or two pages is never "reached".
  const last = sentences.length - 1;
  const atEnd = onShow(last) && !scanAfter(last);
  if (atEnd && ended === false && place > 0) done = true;
  ended = atEnd;
  keepPlace();
  readAhead();
}

const canTurn = (direction) => {
  if (paper) return paper.canTurn(direction);
  const wanted = leaf + direction * across();
  return wanted >= 0 && wanted < leaves;
};

/** Move to the leaf with a page turn, or a short fade on phones and when less motion is asked for. */
function turnTo(wanted) {
  if (paper) return paper.show(wanted);
  finishTurn();
  const from = leaf;
  if (wanted < 0 || wanted >= leaves || wanted - (wanted % across()) === from) return;
  if (calm.matches || across() === 1) {
    showLeaf(wanted);
    $("story").animate([{ opacity: 0 }, { opacity: 1 }], 200);
    return;
  }
  const still = $("story").cloneNode(true);
  showLeaf(wanted);
  const onward = leaf > from;
  still.removeAttribute("id");
  // Copies are only looked at, so they need no separate words.
  for (const span of still.querySelectorAll(".sentence")) span.textContent = span.textContent;
  const face = (number, side) => {
    const half = make("div", "", `face ${side}`);
    const story = still.cloneNode(true);
    story.style.transform = `translateX(${-number * leafWidth}px)`;
    half.append(story);
    if (number < leaves) half.append(make("p", String(number + 1), `number ${side}`));
    return half;
  };
  const [low, high] = onward ? [from, leaf] : [leaf, from];
  const moving = make("div", "", onward ? "leaf" : "leaf back");
  moving.append(face(low + 1, "right"), face(high, "left"));
  const cover = onward ? face(low, "left") : face(high + 1, "right");
  for (const part of [cover, moving]) {
    part.classList.add("turning");
    part.inert = true;
    part.ariaHidden = "true";
  }
  moving.addEventListener("animationend", (event) => { if (event.target === moving) finishTurn(); });
  $("book").append(cover, moving);
}

function finishTurn() {
  for (const part of document.querySelectorAll(".turning")) part.remove();
}

/** The reader turns the page, which also ends narration. */
function turnBy(direction) {
  if (!book || !canTurn(direction)) return;
  letGo();
  if (paper) paper.turn(direction);
  else turnTo(leaf + direction * across());
  announce(pagesInWords());
  if (cameFrom && ++cameFrom.turns > 5) forgetOldPlace();
}

/** The pages on show, for a reader who cannot see them: their numbers, a new chapter, and pages without words. */
function pagesInWords() {
  const pages = visible();
  if (!pages.length) return "The book is closed.";
  const [first, second] = pages;
  const starts = chapters.filter(({ position, page }) => pages.includes(sentences[position]?.leaf ?? page)).map(({ title }) => title);
  const empty = ownPages ? pages.map((number) => {
    const says = { picture: "is a picture", blank: "is blank", failed: "could not be read", scan: "is still being read" }[book.pages[number].state];
    return says && `Page ${number + 1} ${says}`;
  }) : [];
  return [second !== undefined ? `Pages ${first + 1} and ${second + 1} of ${total()}` : `Page ${first + 1} of ${total()}`, ...starts, ...empty, signs()]
    .filter(Boolean).join(". ");
}

/** Where the reader is, in full sentences. */
function whereAmI() {
  const [first] = visible();
  if (first === undefined) return `${book.title}. The book is closed.`;
  const leaf = onShow(place) ? sentences[place].leaf : first;
  const chapter = chapterAt(anchor());
  const { share, left, done: over } = library.recall(book.id) || {};
  return [`${book.title}.`, `Page ${leaf + 1} of ${total()}.`, chapter && chapter.title !== book.title && `${chapter.title.replace(/[.:]+$/, "")}.`,
    `${describe({ share, left, done: over }).replace(" · ", ", ")}.`, chapterLeft() && `${chapterLeft().replace("min ", "minutes ")}.`].filter(Boolean).join(" ");
}

/* --- Moving far, and coming back --- */

let cameFrom = null; // { key, page, turns }: where the reader was before they jumped.

function rememberOldPlace() {
  cameFrom ??= { key: sentences[anchor()]?.key, page: visible()[0], turns: 0 };
  $("go-back").hidden = cameFrom.page === undefined;
  $("go-back").textContent = `Back to page ${cameFrom.page + 1}`;
}
function forgetOldPlace() {
  const focused = document.activeElement === $("go-back");
  cameFrom = null;
  $("go-back").hidden = true;
  if (focused) $("story").focus({ preventScroll: true });
}
$("go-back").addEventListener("click", () => {
  const { key, page } = cameFrom;
  cameFrom.page = undefined; // So that jump() does not offer the way back again.
  jump(positionOf(key), page);
  forgetOldPlace();
  focusStory();
});

/** Go to a line, or to a page without lines, and offer the way back. */
function jump(position, page) {
  rememberOldPlace();
  const playing = isPlaying();
  letGo();
  openHelp(false);
  const line = sentences[position];
  if (line && (page === undefined || !ownPages || line.leaf === page)) {
    if (playing) speak(position);
    else select(position);
  } else turnTo(page);
  announce(pagesInWords());
}
function goToPage(number) {
  if (!Number.isInteger(number) || number < 1 || number > total()) return false;
  jump(sentences.findIndex((sentence) => sentence.leaf === number - 1), number - 1);
  return true;
}

/** The reader's hand is on the page, so narration ends. */
function letGo() {
  stop();
  current = -1;
  markCurrent();
}
for (const button of document.querySelectorAll(".turn-back")) button.addEventListener("click", () => turnBy(-1));
for (const button of document.querySelectorAll(".turn-on")) button.addEventListener("click", () => turnBy(1));

let touch = null;
$("book").addEventListener("touchstart", (event) => {
  touch = event.touches.length === 1 ? event.touches[0] : null;
}, { passive: true });
$("book").addEventListener("touchend", (event) => {
  if (!touch || !getSelection().isCollapsed) return;
  const x = event.changedTouches[0].clientX - touch.clientX;
  const y = event.changedTouches[0].clientY - touch.clientY;
  if (Math.abs(x) > 50 && Math.abs(x) > 2 * Math.abs(y)) turnBy(x < 0 ? 1 : -1);
});

function markCurrent() {
  paper?.spoken(current);
  const old = $("story").querySelector(".current");
  old?.classList.remove("current");
  old?.removeAttribute("aria-current");
  const span = sentences[current]?.span;
  span?.classList.add("current");
  span?.setAttribute("aria-current", "true");
  // One tab stop for the text; the arrow keys move from sentence to sentence.
  for (const other of $("story").querySelectorAll(".sentence")) other.tabIndex = -1;
  const stop = visible().length ? sentences[anchor()]?.span : null;
  if (stop) stop.tabIndex = 0;
  for (const step of $("steps").children) {
    const position = Number(step.dataset.position);
    step.classList.toggle("done", position < current);
    if (position === current) step.setAttribute("aria-current", "true");
    else step.removeAttribute("aria-current");
  }
}

/** Choose a sentence. Listen will start here. */
function select(position) {
  if (!sentences[position]) return;
  dropRange();
  if (state !== "idle") stop();
  current = place = position;
  if (onShow(position)) markCurrent();
  else turnTo(sentences[position].leaf);
  keepPlace();
}

function showSteps() {
  const here = visible();
  $("steps").replaceChildren(...sentences.flatMap(({ leaf: at }, position) => {
    if (!here.includes(at)) return [];
    const step = make("button");
    step.dataset.position = position;
    step.append(make("i"));
    return [step];
  }));
  [...$("steps").children].forEach((step, index) => {
    step.ariaLabel = `Sentence ${index + 1}`;
    step.tabIndex = index ? -1 : 0;
  });
}
$("steps").addEventListener("click", (event) => {
  const step = event.target.closest("button");
  if (step) goTo(Number(step.dataset.position));
});
$("steps").addEventListener("keydown", (event) => {
  const next = { ArrowRight: "nextElementSibling", ArrowLeft: "previousElementSibling" }[event.key];
  if (!next) return;
  event.preventDefault();
  event.stopPropagation();
  document.activeElement[next]?.focus();
});

/* --- Light and text size --- */

const LIGHTS = ["morning", "shade", "lamp", "candle", "moon"];
const settings = {
  light: "lamp", size: 0, sound: true, speed: 1, view: "pages", helpLanguage: "", pen: "yellow", ribbon: "red",
  voice: "story", moods: true, keys: true, rebounds: true, knowsEyes: false, ...recall("settings"),
};

function setLight(light) {
  settings.light = LIGHTS.includes(light) ? light : "lamp";
  document.documentElement.dataset.light = settings.light;
  paper?.light(settings.light);
  for (const button of document.querySelectorAll("[data-choice]")) button.setAttribute("aria-pressed", button.dataset.choice === settings.light);
  remember("settings", settings);
}
for (const button of document.querySelectorAll("[data-choice]")) button.addEventListener("click", () => setLight(button.dataset.choice));
$("phone-light").addEventListener("click", () => {
  setLight(LIGHTS[(LIGHTS.indexOf(settings.light) + 1) % LIGHTS.length]);
  announce($("reader").querySelector(".lights [aria-pressed=true]").textContent);
});
setLight(settings.light);

function setSound(on) {
  settings.sound = on;
  paper?.sound(on);
  $("sound").checked = on;
  remember("settings", settings);
}
$("sound").addEventListener("change", () => setSound($("sound").checked));
setSound(settings.sound);

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
function setSpeed(speed) {
  settings.speed = SPEEDS.includes(speed) ? speed : 1;
  // The voice keeps its pitch. A new clip starts at the default rate, so set both.
  setPace();
  for (const button of document.querySelectorAll(".speed")) {
    button.textContent = `Speed ${settings.speed}×`;
  }
  remember("settings", settings);
}
for (const button of document.querySelectorAll(".speed")) {
  button.addEventListener("click", () => {
    setSpeed(SPEEDS[(SPEEDS.indexOf(settings.speed) + 1) % SPEEDS.length]);
    announce(button.textContent);
  });
}

function changeSpeed(step) {
  const order = [...SPEEDS].sort((a, b) => a - b);
  setSpeed(order[Math.max(0, Math.min(order.length - 1, order.indexOf(settings.speed) + step))]);
  return `Speed ${settings.speed}`;
}

const textSize = () => settings.size || (narrow.matches ? 21 : 25);

function setSize(size) {
  settings.size = Math.min(34, Math.max(19, size));
  remember("settings", settings);
  layOut();
  announce(`Text size ${settings.size}`);
}
// The book's own pages come closer instead: their letters have a size of their own.
$("smaller").addEventListener("click", () => (ownPages ? zoomBy(-1) : setSize(Math.max(20, textSize() - 2))));
$("larger").addEventListener("click", () => (ownPages ? zoomBy(1) : setSize(textSize() + 2)));
const ZOOMS = [1, 1.35, 1.8, 2.4, 3.2];
let zoom = 1;
function setZoom(next) {
  zoom = next;
  paper?.zoom(zoom);
  $("smaller").ariaLabel = ownPages ? "Further away" : "Smaller text";
  $("larger").ariaLabel = ownPages ? "Closer" : "Larger text";
  for (const [ids, at] of [[["smaller"], 0], [["larger"], ZOOMS.length - 1]]) {
    for (const id of ids) $(id).setAttribute("aria-disabled", Boolean(ownPages) && zoom === ZOOMS[at]);
  }
}
function zoomBy(step) {
  const next = ZOOMS[ZOOMS.indexOf(zoom) + step];
  if (!ownPages) return setSize(textSize() + step * 2);
  if (!next) return;
  setZoom(next);
  announce(zoom === 1 ? "The whole book" : `${zoom} times closer. Drag the page to look around.`);
}
for (const button of document.querySelectorAll(".zoom-in")) button.addEventListener("click", () => zoomBy(1));
for (const button of document.querySelectorAll(".zoom-out")) button.addEventListener("click", () => zoomBy(-1));
$("phone-size").addEventListener("click", () => setSize(textSize() >= 33 ? 19 : textSize() + 2));

const tile = (row, column, seed) => {
  const wave = Math.sin(row * 127.1 + column * 311.7 + seed) * 43758.5453;
  return wave - Math.floor(wave);
};
for (let row = 0; row < 9; row++) {
  for (let column = 0; column < 15; column++) {
    // Tiles gather at the sides and never sit behind the book.
    if (tile(row, column, 1) >= ([0.6, 0.42, 0.24][Math.min(column, 14 - column)] ?? 0)) continue;
    const square = make("i", "", tile(row, column, 2) < 0.62 ? "" : "b");
    Object.assign(square.style, { left: `${column * 100 / 15}%`, top: `${row * 100 / 9}%` });
    for (const area of document.querySelectorAll(".tiles")) area.append(square.cloneNode());
  }
}

/* --- Help beside the book --- */

let tab = "word";
let chosen = null; // { word, position }
let asked = 0; // Late answers for something else are ignored.

function openHelp(open) {
  $("help").classList.toggle("open", open);
  $("help-button").setAttribute("aria-expanded", open);
}
$("help-button").addEventListener("click", () => {
  openHelp(!$("help").classList.contains("open"));
  $("help").focus();
});
$("help-close").addEventListener("click", () => {
  openHelp(false);
  seen($("help-button")).focus();
});

const languages = () => ({ language: book.language, helpLanguage: settings.helpLanguage || book.language });
$("help-language").addEventListener("change", () => {
  settings.helpLanguage = $("help-language").value;
  remember("settings", settings);
  if (tab === "word" && chosen) showMeaning();
});

const saying = new Audio(); // Words and answers, apart from the story.

/** A button that reads a word or an answer aloud. The story stops first. */
function hearButton(name, text, language) {
  const button = make("button", "Hear it", "line-button");
  button.ariaLabel = `Hear ${name}`;
  button.addEventListener("click", async () => {
    stop();
    button.textContent = "Loading…";
    // Started inside the tap, because phones allow sound only then.
    saying.src = SILENCE;
    saying.play().catch(() => {});
    try {
      const clip = await clipFor(text, language);
      if (!button.isConnected) return;
      URL.revokeObjectURL(saying.src);
      saying.src = URL.createObjectURL(clip);
      await saying.play();
    } catch (error) {
      if (error.name !== "AbortError") announce($("audio-message").textContent = error.message);
    } finally {
      button.textContent = "Hear it";
    }
  });
  return button;
}

/** Show a card, then fill it with the answer. */
async function answerIn(title, question, spoken, written, area = $("panel")) {
  const mine = ++asked;
  const card = make("div", "", "card");
  if (title) {
    const heading = make("h2", title);
    heading.lang = book.language;
    card.append(heading);
    card.append(hearButton(`“${title}”`, title, book.language));
  }
  const answer = make("p", "Looking…", "answer");
  card.append(answer);
  area.replaceChildren(card);
  try {
    const found = await question();
    if (mine !== asked) return;
    if (found.unsure) {
      answer.textContent = "I can’t tell from this page.";
    } else {
      const text = found.meaning || found.answer;
      answer.lang = written;
      answer.textContent = text;
      const more = (name, words, lang) => {
        const line = make("p", `${name}: `, "meta");
        const quote = make("span", words);
        quote.lang = lang;
        line.append(quote);
        card.append(line);
      };
      if (found.translation) more("In one word", found.translation, written);
      if (!title && text.length <= 600) card.append(hearButton("this answer", text, written));
      if (title) card.append(saveButton(title, sentences[chosen.position].key, text, written));
    }
  } catch (error) {
    if (mine !== asked) return;
    answer.textContent = error.message;
  }
  announce(`${spoken} ${answer.textContent}`);
}

/** Keep a word and its meaning with this book. */
function saveButton(word, key, meaning, language) {
  const button = make("button", "", "line-button");
  const at = () => savedWords.findIndex((saved) => saved.word === word && saved.key === key);
  const name = () => { button.textContent = at() < 0 ? "Save word" : "Saved. Remove"; };
  name();
  button.addEventListener("click", () => {
    const saved = at();
    if (saved < 0) savedWords.push({ word, key, meaning, language });
    else savedWords.splice(saved, 1);
    keepPlace();
    name();
    announce(saved < 0 ? "Word saved. You will find it under Notes." : "Word removed");
  });
  return button;
}

/** The paragraph around a sentence, cut down if it is too long to send. */
function around({ paragraph, text }) {
  if (paragraph.length <= 4800) return paragraph;
  const from = Math.max(0, paragraph.indexOf(text) - 2000);
  return paragraph.slice(from, from + 4800);
}

$("tools").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  const sentence = sentences[anchor()];
  if (!button?.dataset.ask || !sentence) return;
  const { ask, size } = button.dataset;
  const paragraph = around(sentence);
  const text = size === "line" ? sentence.text : paragraph;
  const { language, helpLanguage } = languages();
  if (ask === "translate" && language === helpLanguage) {
    asked++;
    const message = "Choose another language under “Help in”, then press Translate.";
    $("panel").replaceChildren(make("p", message));
    announce(message);
    return $("help-language").focus();
  }
  chosen = null;
  chooseWord(null);
  answerIn("", () => ask === "translate" ? helper.translate({ text, language, helpLanguage })
    : helper.help({ action: ask, text, paragraph, language, helpLanguage }), "", ask === "simplify" ? language : helpLanguage);
  $("panel").scrollIntoView({ block: "nearest" });
});

function showTab(name) {
  tab = name;
  asked++;
  for (const button of document.querySelectorAll("[data-tab]")) button.setAttribute("aria-pressed", button.dataset.tab === name);
  $("tools").hidden = name !== "word";
  $("help-in").hidden = name === "marks" || name === "find";
  $("note-box").hidden = name !== "marks" || !writing;
  $("help-language").value = languages().helpLanguage;
  if (name === "word") {
    if (chosen) return showMeaning();
    $("panel").replaceChildren(make("p", "Tap a word in the book to see what it means, highlight its line or write a note."));
  } else if (name === "story") $("panel").replaceChildren(...story.storyTab(summarisePages));
  else if (name === "find") $("panel").replaceChildren(...story.findTab());
  else showKept();
}

/** The words of the pages on show. */
const textOnShow = () => sentences.filter((_, position) => onShow(position)).map((sentence) => sentence.text).join(" ").slice(0, 4900);

function summarisePages(area) {
  const text = textOnShow();
  if (!text) return area.replaceChildren(make("p", "There is no text here to summarise."));
  answerIn("", () => helper.help({ action: "summarise", text, paragraph: text, ...languages() }), "In short:", languages().helpLanguage, area);
}

/** A picture may have words worth reading, but reading it costs money, so the reader decides. */
const readButtons = () => (ownPages ? visible().filter((number) => ["picture", "failed"].includes(book.pages[number].state)) : []).map((number) => {
  const read = make("button", `Read the words on page ${number + 1}`, "line-button");
  read.addEventListener("click", () => readPicture(number));
  return read;
});
for (const button of document.querySelectorAll("[data-tab]")) button.addEventListener("click", () => showTab(button.dataset.tab));

$("panel").addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !narrowHelp.matches) focusStory();
});
const narrowHelp = matchMedia("(max-width: 1000px)");

function showMeaning() {
  const { word, position } = chosen;
  const sentence = sentences[position];
  answerIn(word, () => helper.meaning({ word, sentence: sentence.text, paragraph: around(sentence), ...languages() }), `${word}:`, languages().helpLanguage);
}

function chooseWord(span) {
  $("story").querySelector(".chosen")?.classList.remove("chosen");
  span?.classList.add("chosen");
  paper?.pick(span ? {
    position: Number(span.closest(".sentence").dataset.position), start: Number(span.dataset.start), word: span.textContent,
  } : null);
}

/** A tap on the paper: offset is the letter of the sentence that was touched. */
function tapWord(position, offset, x, y) {
  select(position);
  if (marking) return paint(wholeLine(position)); // The highlighter is out, so a tap marks the line.
  const words = [...sentences[position].span.querySelectorAll(".word")];
  // Punctuation belongs to the word before it.
  const word = words.findLast((other) => Number(other.dataset.start) <= offset) || words[0];
  chooseWord(word);
  lineMenu(position, word?.textContent, { x, y });
}

/** What the reader can do with a word and its line. */
function lineMenu(position, word, at) {
  const { key } = sentences[position];
  const button = (name, run) => {
    const one = make("button", name);
    one.addEventListener("click", () => {
      closeMenu(true);
      run();
    });
    return one;
  };
  const note = notes[key];
  const row = make("div", "", "row-of");
  row.append(...[word && button("Meaning", () => explain(word, position)), button("Listen", () => speak(position)),
    button(note ? "Edit note" : "Note", () => writeNote(key)), button("Bookmark", () => toast(bookmarkLine(position), true))].filter(Boolean));
  openMenu(word ? `“${word}” and its line` : "This line", [
    note && make("p", note.length > 90 ? `${note.slice(0, 90)}…` : note, "written"), row,
    swatches("Highlight the line", PENS, marks.get(position), (colour) => {
      closeMenu(true);
      toast(highlight(position, colour), true);
    }),
  ], at);
}

/* Selecting and highlighting: words, lines or whole paragraphs. */

const wholeLine = (position) => ({ from: { i: position, at: 0 }, to: { i: position, at: sentences[position].text.length } });

/** The letters of each line inside a range: [position, from, to]. */
function linesOf({ from, to }) {
  const lines = [];
  for (let i = from.i; i <= to.i; i++) lines.push([i, i === from.i ? from.at : 0, i === to.i ? to.at : sentences[i].text.length]);
  return lines;
}
const textOf = (range) => linesOf(range).map(([i, from, to]) => sentences[i].text.slice(from, to)).join(" ").trim();
/** The words of a line that are highlighted. */
const markedText = (position) => (spans.get(position) || [[0]]).map(([from, to]) => sentences[position].text.slice(from, to).trim()).join(" … ");

/** What “this” means now: the words the reader selected, or their line. */
const chosenRange = () => selected || (sentences[anchor()] ? wholeLine(anchor()) : null);

function dropRange() {
  if (!selected) return;
  selected = null;
  paper?.choose(null);
}

/** Remember how things are, so that the next change can be undone. */
function beforeChange() {
  undo.push({ marks: new Map(marks), spans: new Map(spans), notes: { ...notes }, bookmarks: new Map(bookmarks) });
  if (undo.length > 30) undo.shift();
}
function undoLast() {
  const before = undo.pop();
  if (!before) return "There is nothing to undo.";
  ({ marks, spans, notes, bookmarks } = before);
  keptChanged();
  return "Undone";
}
function keptChanged() {
  showKeepsakes();
  showSigns();
  keepPlace();
  if (tab === "marks" && !writing) showTab("marks");
}

/** Colour every word in a range. Words next to each other become one highlight. A line has one colour. */
function highlightRange(range, colour) {
  beforeChange();
  for (const [i, from, to] of linesOf(range)) {
    const { text } = sentences[i];
    const before = marks.has(i) ? spans.get(i) || [[0, text.length]] : [];
    const joined = [...before, [from, to]].sort((a, b) => a[0] - b[0]).reduce((all, part) => {
      const last = all.at(-1);
      // Only spaces and signs between two parts: they are one.
      if (last && !/[\p{L}\p{N}]/u.test(text.slice(last[1], part[0]))) last[1] = Math.max(last[1], part[1]);
      else all.push([...part]);
      return all;
    }, []);
    marks.set(i, colour);
    const bare = (words) => !/[\p{L}\p{N}]/u.test(words);
    if (joined.length === 1 && bare(text.slice(0, joined[0][0])) && bare(text.slice(joined[0][1]))) spans.delete(i);
    else spans.set(i, joined);
  }
  settings.pen = colour;
  remember("settings", settings);
  showPen();
  keptChanged();
  const said = `Highlighted in ${PENS[colour].name.toLowerCase()}: ${PENS[colour].means}`;
  announce(said);
  return said;
}
/** Take the highlight off every line that a range touches. */
function clearRange(range) {
  const lines = linesOf(range).filter(([i]) => marks.has(i));
  if (!lines.length) return "There is no highlight here.";
  beforeChange();
  for (const [i] of lines) {
    marks.delete(i);
    spans.delete(i);
  }
  keptChanged();
  announce("Highlight removed");
  return "Highlight removed";
}

/** Highlight a line, or take the highlight away when it already has this colour. */
function highlight(position, colour) {
  if (!sentences[position]) return "There is no line here to highlight.";
  const range = wholeLine(position);
  return marks.get(position) === colour && !spans.has(position) ? clearRange(range) : highlightRange(range, colour);
}

/** The reader's place is here now, but the reading light must not cover the colour. */
function showOnly({ from }) {
  place = from.i;
  current = -1;
  markCurrent();
  keepPlace();
}

/** The highlighter is in the reader's hand: what they touch is coloured at once. */
function paint(range) {
  dropRange();
  showOnly(range);
  toast(highlightRange(range, settings.pen), true);
}

/** The reader selected some words. */
function chooseRange(range, at) {
  if (marking) return paint(range);
  chooseWord(null);
  showOnly(range);
  selected = range;
  paper?.choose(range);
  const text = textOf(range);
  const inside = linesOf(range);
  const coloured = inside.every(([i]) => marks.has(i)) ? marks.get(range.from.i) : "";
  const run = (name, work) => {
    const one = make("button", name);
    one.addEventListener("click", () => {
      closeMenu(true);
      work();
    });
    return one;
  };
  const row = make("div", "", "row-of");
  const short = inside.length === 1 && text.length <= 60;
  row.append(...[
    short ? run("Meaning", () => explainWords(text, range.from.i)) : run("Explain", () => helpWith("explain", range)),
    run("Translate", () => helpWith("translate", range)), run("Listen", () => speak(range.from.i)),
    run("Note", () => writeNote(sentences[range.from.i].key)),
    inside.some(([i]) => marks.has(i)) && run("Clear", () => toast(clearRange(range), true)),
  ].filter(Boolean));
  openMenu("The words you selected", [swatches("Highlight them", PENS, coloured, (colour) => {
    closeMenu(true);
    dropRange();
    toast(highlightRange(range, colour), true);
  }), row], at);
  announce(`Selected: ${text.slice(0, 200)}`);
}
/** select() would drop the words, so this keeps them in front of the reader. */
function explainWords(word, position) {
  chosen = { word, position };
  openHelp(true);
  showTab("word");
}

/** The words of a range with what is around them, ready to send. */
function askAbout(range) {
  const text = textOf(range).slice(0, 4800);
  const own = around(sentences[range.from.i]);
  return { text, paragraph: own.includes(text) ? own : text };
}
function helpWith(action, range) {
  const { text, paragraph } = askAbout(range);
  const { language, helpLanguage } = languages();
  chosen = null;
  openHelp(true);
  showTab("word");
  if (action === "translate" && language === helpLanguage) {
    $("panel").replaceChildren(make("p", "Choose another language under “Help in”, then select the words again."));
    return $("help-language").focus();
  }
  answerIn("", () => action === "translate" ? helper.translate({ text, language, helpLanguage })
    : helper.help({ action, text, paragraph, language, helpLanguage }), "", helpLanguage);
}

/* The highlighter: pick it up once, then every drag or tap colours. */

let marking = false;
function showPen() {
  $("marker").setAttribute("aria-pressed", marking);
  $("marker").dataset.colour = settings.pen;
  $("marker").title = $("marker").ariaLabel = `Highlighter, ${PENS[settings.pen].name.toLowerCase()}`;
}
function setMarking(on) {
  marking = on;
  dropRange();
  showPen();
  paper?.marker(on);
  $("reader").classList.toggle("marking", on);
}
$("marker").addEventListener("click", (event) => {
  if (marking) {
    setMarking(false);
    return toast("Highlighter put away");
  }
  setMarking(true);
  const at = { ...beside(event.currentTarget), focus: !event.detail };
  openMenu("Colour of the highlighter", [swatches("Colour of the highlighter", PENS, settings.pen, (colour) => {
    settings.pen = colour;
    remember("settings", settings);
    showPen();
    closeMenu(true);
  })], at);
  toast("Drag over words to colour them, or tap a line. Press the pen again to stop.");
});

/** A tap that touched no word. */
function missed() {
  dropRange();
  if (closeMenu()) return;
  if (!ownPages || !visible().length || paper.tappable()) return;
  const known = sentences.some((_, position) => onShow(position));
  const message = known ? "The words on this scan could not be found, so they cannot be tapped here. Press “Large text” to tap them. Listen works here too."
    : "This page is a picture. If it has words on it, choose “Story” to have them read.";
  chosen = null;
  openHelp(true);
  showTab("word");
  $("panel").replaceChildren(make("p", message));
  announce(message);
}

function explain(word, position) {
  select(position);
  chosen = { word, position };
  openHelp(true);
  showTab("word");
}

/** The middle of a line or button on the screen, for a menu to open beside. */
function beside(element) {
  // Next to the real book, the lines themselves are out of sight.
  const box = (paper && $("story").contains(element) ? $("stage") : seen(element)).getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + Math.min(box.height / 2, 60) };
}
$("mark").addEventListener("click", ({ currentTarget }) => {
  const position = anchor();
  if (!sentences[position]) return;
  openMenu("Highlight the line", [swatches("Colour", PENS, marks.get(position), (colour) => {
    highlight(position, colour);
    closeMenu(true);
  })], { ...beside(currentTarget), focus: true });
});

$("story").addEventListener("click", (event) => {
  const span = event.target.closest(".sentence");
  // Leave the click alone when the reader is selecting text.
  if (!span || !getSelection().isCollapsed) return;
  const word = event.target.closest(".word");
  const position = Number(span.dataset.position);
  select(position);
  chooseWord(word);
  // A screen reader clicks without a real pointer, and then the keyboard goes into the menu.
  lineMenu(position, word?.textContent, event.detail && !paper ? { x: event.clientX, y: event.clientY } : { ...beside(span), focus: true });
});
// The plain reader: words selected the way the browser does it.
function rangeInText() {
  const selection = getSelection();
  if (selection.isCollapsed || !selection.rangeCount || !$("story").contains(selection.anchorNode)) return null;
  const inside = selection.getRangeAt(0);
  const words = [...$("story").querySelectorAll(".word")].filter((word) => {
    if (!inside.intersectsNode(word)) return false;
    const own = document.createRange();
    own.selectNodeContents(word);
    // Touching only the edge of a word does not take it.
    return inside.compareBoundaryPoints(Range.START_TO_END, own) > 0 && inside.compareBoundaryPoints(Range.END_TO_START, own) < 0;
  });
  if (!words.length) return null;
  const end = (word, after) => ({ i: Number(word.closest(".sentence").dataset.position), at: Number(word.dataset.start) + (after ? word.textContent.length : 0) });
  return { range: { from: end(words[0]), to: end(words.at(-1), true) }, box: inside.getBoundingClientRect() };
}
function takeSelection() {
  const found = rangeInText();
  if (!found) return;
  const { range, box } = found;
  if (marking) getSelection().removeAllRanges();
  chooseRange(range, { x: box.left + box.width / 2, y: box.top });
}
$("story").addEventListener("mouseup", takeSelection);
// On a phone the selection grows with its handles, so wait until it rests.
document.addEventListener("selectionchange", () => {
  clearTimeout(takeSelection.timer);
  if (paper || !book || !matchMedia("(pointer: coarse)").matches) return;
  takeSelection.timer = setTimeout(takeSelection, 700);
});

/* --- Notes and bookmarks --- */

const pageOf = (position) => sentences[position]?.leaf ?? 0;
let shownKind = ""; // Which kind the Notes tab shows. Empty shows them all.

/** Everything the reader kept in this book, in reading order. */
function kept() {
  return [
    ...Object.entries(notes).map(([key, note]) => ({ kind: "note", name: "Note", position: positionOf(key), text: note, remove: () => delete notes[key] })),
    ...[...bookmarks].map(([key, colour]) => ({
      kind: "bookmark", name: `${RIBBONS[colour]} bookmark`, colour, position: positionOf(key), remove: () => bookmarks.delete(key),
    })),
    ...[...marks].map(([position, colour]) => ({
      kind: colour, name: `${PENS[colour].name} ${PENS[colour].sign} ${PENS[colour].means}`, colour, position, part: spans.has(position) && markedText(position),
      remove: () => { marks.delete(position); spans.delete(position); },
    })),
    ...savedWords.map((saved) => ({
      kind: "word", name: "Word", position: positionOf(saved.key), word: saved.word, text: saved.meaning, language: saved.language,
      remove: () => savedWords.splice(savedWords.indexOf(saved), 1),
    })),
  ].filter(({ position }) => position !== undefined).sort((a, b) => a.position - b.position);
}

/** The Notes tab: one list of everything, which can show one kind at a time. */
function showKept() {
  const all = kept();
  const kinds = [["", "Everything"], ["note", "Notes"], ["bookmark", "Bookmarks"], ["word", "Words"],
    ...Object.entries(PENS).map(([id, { name, means }]) => [id, `${name}: ${means}`])];
  const has = (id) => all.filter(({ kind }) => !id || kind === id).length;
  if (shownKind && !has(shownKind)) shownKind = "";
  const label = make("label", "Show", "choice");
  const choose = make("select");
  choose.id = "kind";
  choose.append(...kinds.filter(([id]) => !id || has(id)).map(([id, name]) => {
    const option = make("option", `${name} (${has(id)})`);
    option.value = id;
    option.selected = id === shownKind;
    return option;
  }));
  choose.addEventListener("change", () => {
    shownKind = choose.value;
    showKept();
    $("kind").focus();
  });
  label.append(choose);
  const list = all.filter(({ kind }) => !shownKind || kind === shownKind).map(({ kind, name, colour, position, part, text, word, language, remove }) => {
    const item = make("div", "", "card kept");
    item.dataset.kind = kind === "bookmark" ? "ribbon" : kind;
    if (colour) item.dataset.colour = colour;
    const link = make("button");
    link.append(make("span", `${name} · Page ${pageOf(position) + 1}`, "note"));
    const quote = make("span", word || part || sentences[position].text, "quote");
    quote.lang = book.language;
    link.append(quote);
    if (text) {
      const own = make("span", text, "written");
      if (language) own.lang = language;
      link.append(own);
    }
    link.addEventListener("click", () => {
      jump(position);
      sentences[position].span?.focus({ preventScroll: true });
    });
    const row = make("div", "", "row-of");
    if (kind === "note") {
      const edit = make("button", "Edit", "line-button");
      edit.addEventListener("click", () => writeNote(sentences[position].key));
      row.append(edit);
    }
    const away = make("button", "Remove", "line-button");
    away.ariaLabel = `Remove: ${name}, page ${pageOf(position) + 1}`;
    away.addEventListener("click", () => {
      beforeChange();
      remove();
      showKeepsakes();
      showSigns();
      keepPlace();
      showKept();
      announce("Removed");
      ($("kind") || $("help")).focus();
    });
    row.append(away);
    item.append(link, row);
    return item;
  });
  $("panel").replaceChildren(...(all.length ? [label, ...list]
    : [make("p", "Your notes, highlights, bookmarks and saved words will wait for you here. Tap a line in the book to begin.")]));
}

const bookmarksHere = () => [...bookmarks.keys()].filter((key) => startsHere(positionOf(key)));

/** What is on the pages in front of the reader, in words. */
function signs() {
  const written = Object.keys(notes).filter((key) => startsHere(positionOf(key))).length;
  return [bookmarksHere().length ? "Bookmarked" : "", written ? (written === 1 ? "1 note" : `${written} notes`) : ""].filter(Boolean).join(" · ");
}

function showSigns() {
  const [here] = bookmarksHere();
  $("bookmark").setAttribute("aria-pressed", Boolean(here));
  $("bookmark").querySelector("span").textContent = here ? "Bookmarked" : "Bookmark";
  if (here) $("bookmark").dataset.colour = bookmarks.get(here);
  else delete $("bookmark").dataset.colour;
}

/* Notes: one box, for one line at a time. */

let writing = ""; // The key of the line the open note is about.

function writeNote(key) {
  if (!key) return announce(visible().length ? "There is no text on this page to hold a note." : "Open the book to write a note.");
  writing = key;
  if (isPlaying()) toggle(); // The voice would turn the page away from under the note.
  openHelp(true);
  showTab("marks");
  $("note-line").textContent = sentences[positionOf(key)].text;
  $("note-line").lang = book.language;
  $("note-text").value = notes[key] || "";
  $("help").scrollTop = 0;
  $("note-text").focus();
}
$("note-text").addEventListener("input", ({ target }) => {
  if (target.value.trim()) notes[writing] = target.value;
  else delete notes[writing];
  if (!keepPlace()) notice("This browser would not save your note. It will be gone when you close this page.");
});
$("note-text").addEventListener("change", () => {
  showKeepsakes();
  showSigns();
});
$("note-text").addEventListener("focusin", () => {
  if (isPlaying()) toggle();
});
function closeNote() {
  const position = positionOf(writing);
  writing = "";
  showKeepsakes();
  showSigns();
  showTab("marks");
  announce(notes[sentences[position]?.key] ? "Note saved" : "No note written");
  openHelp(false);
  (sentences[position]?.span?.isConnected ? sentences[position].span : $("story")).focus({ preventScroll: true });
}
$("note-done").addEventListener("click", closeNote);
$("write").addEventListener("click", () => writeNote(sentences[anchor()]?.key));

/* Bookmarks: a ribbon over the top of the page. */

/** The first line that starts on a page, which its bookmark holds on to. */
const topOf = (number) => sentences.find((sentence) => sentence.leaf === number)?.key;

function setRibbon(leaf, colour, line) {
  beforeChange();
  const here = [...bookmarks.keys()].filter((key) => sentences[positionOf(key)]?.leaf === leaf);
  for (const key of here) bookmarks.delete(key);
  if (colour) {
    bookmarks.set(line || here[0] || topOf(leaf), colour);
    settings.ribbon = colour;
    remember("settings", settings);
  }
  showKeepsakes();
  showSigns();
  keepPlace();
  if (tab === "marks") showTab("marks");
  const said = colour ? `Page ${leaf + 1} bookmarked with a ${RIBBONS[colour].toLowerCase()} ribbon` : "Bookmark removed";
  announce(said);
  return said;
}

/** Put a ribbon on a page at once, then offer its colours. On a page that has one, offer to change or remove it. */
function ribbonMenu(leaf, at) {
  if (!topOf(leaf)) return announce("There is no text on this page to hold a bookmark.");
  const known = [...bookmarks].find(([key]) => sentences[positionOf(key)]?.leaf === leaf)?.[1];
  if (!known) setRibbon(leaf, settings.ribbon);
  const remove = make("button", "Remove bookmark");
  remove.addEventListener("click", () => {
    setRibbon(leaf, "");
    closeMenu(true);
  });
  const choices = Object.fromEntries(Object.entries(RIBBONS).map(([id, name]) => [id, { name }]));
  const colours = swatches("Colour of the ribbon", choices, known || settings.ribbon, (colour) => {
    setRibbon(leaf, colour);
    closeMenu(true);
  });
  colours.classList.add("ribbons");
  openMenu(`Bookmark on page ${leaf + 1}`, [colours, remove], at);
}
/** The page a bookmark goes on: the one that has it, or the one with the reader's line. */
function bookmarkLeaf() {
  const [here] = bookmarksHere();
  if (here) return sentences[positionOf(here)].leaf;
  const own = sentences[anchor()]?.leaf;
  return visible().includes(own) && topOf(own) ? own : visible().find(topOf);
}
$("bookmark").addEventListener("click", (event) => {
  const leaf = bookmarkLeaf();
  if (leaf === undefined) return announce(visible().length ? "There is no text on this page to hold a bookmark." : "Open the book first.");
  ribbonMenu(leaf, { ...beside(event.currentTarget), focus: !event.detail });
});
function toggleBookmark() {
  const leaf = bookmarkLeaf();
  if (leaf === undefined) return "Open the book first.";
  return setRibbon(leaf, bookmarksHere().length ? "" : settings.ribbon);
}
/** Bookmark one line: the ribbon goes on its page, and the bookmark leads back to the line itself. */
function bookmarkLine(position) {
  const line = sentences[position];
  if (!line) return "Open the book first.";
  setRibbon(line.leaf, settings.ribbon, line.key);
  return `Bookmarked this line on page ${line.leaf + 1}`;
}

/* --- The original --- */

let picture = { of: "", url: "" };

/** The page of the file that the first line on show came from. */
function pageOnShow() {
  if (paper) return paper.source() ?? 0;
  const block = [...$("story").children].find((each) => leafAt([...each.getClientRects()].at(-1)) >= leaf);
  const line = sentences.find((_, position) => onShow(position));
  return Math.max(Number(block?.dataset.source ?? 0), line?.source ?? 0);
}

/** The first and last pages of the file with something on show, notes included. */
function pagesOnShow() {
  if (ownPages) return [visible()[0] ?? 0, visible().at(-1) ?? 0];
  const last = visible().at(-1);
  const notes = paper ? paper.notes().map((index) => blocks[index])
    : blocks.filter(({ note }, index) => note && leafAt($("story").children[index].getClientRects()[0]) <= last
      && leafAt([...$("story").children[index].getClientRects()].at(-1)) >= leaf);
  const all = [pageOnShow(), ...[...notes, ...sentences.filter((_, position) => onShow(position))].map(({ source }) => source)];
  return [Math.min(...all), Math.max(...all)];
}

async function showOriginal() {
  if ($("original").hidden || !book) return;
  const page = book.pages[pageOnShow()];
  $("read-page").hidden = !["picture", "failed"].includes(page.state);
  const wantedPicture = `${book.id} ${page.number}`;
  if (picture.of === wantedPicture) return;
  URL.revokeObjectURL(picture.url);
  const mine = picture = { of: wantedPicture, url: "" };
  $("original-image").hidden = true;
  $("original-note").textContent = "Opening the original…";
  try {
    const file = await fileOf(book.id);
    const drawn = file && (await file.picture(page.number));
    if (picture !== mine) return;
    if (!drawn) throw new Error("gone");
    mine.url = URL.createObjectURL(drawn);
    $("original-image").alt = `Original of page ${page.number}`;
    $("original-image").src = mine.url;
    $("original-image").hidden = false;
    $("original-note").textContent = "";
  } catch {
    if (picture === mine) $("original-note").textContent = "The original could not be shown. Add the file again to see it.";
  }
}
$("read-page").addEventListener("click", () => readPicture(pageOnShow()));

/** Have a picture page, or one that failed, read as a scan. */
function readPicture(index) {
  if (scanning) return announce("Another page is being read. Please try again in a moment.");
  Object.assign(book.pages[index], { state: "scan", forced: true, picture: true });
  $("read-page").hidden = true;
  notice("Reading this page…");
  announce("Reading this page");
  readAhead([index]);
}
$("original-button").addEventListener("click", () => {
  const open = $("original").hidden;
  $("original").hidden = !open;
  $("original-button").setAttribute("aria-expanded", open);
  $("spread").classList.toggle("beside", open);
  layOut();
});

/* --- Narration --- */

let state = "idle"; // idle | loading | playing | paused
let loaded = -1; // The sentence whose clip is in the audio element.
let clipUrl = "";
let listenOn = ""; // Narration is waiting for the pages after the sentence with this key.
let allowed = false;
const isPlaying = () => state === "playing" || state === "loading";

function setState(next) {
  state = next;
  ears.update();
  stayAwake(isPlaying());
  if (navigator.mediaSession) navigator.mediaSession.playbackState = { idle: "none", paused: "paused" }[next] || "playing";
  $("play").textContent = { idle: "Listen", loading: "Loading…", playing: "Pause", paused: "Continue" }[next];
}

function stop() {
  listenOn = "";
  loaded = -1;
  if (byDevice) hushDevice();
  byDevice = false;
  audio.pause();
  audio.removeAttribute("src");
  if (clipUrl) URL.revokeObjectURL(clipUrl);
  clipUrl = "";
  $("audio-message").textContent = "";
  setState("idle");
}

/* The storyteller slows for sad parts and hurries through tense ones. Prism names the mood of ten paragraphs at a time. */
const moods = new Map(); // By block. "" while it is being asked for.
const PACE = { calm: 0.96, tense: 1.06, joyful: 1.03, sad: 0.92, neutral: 1 };
const REST = { calm: 260, tense: 40, joyful: 90, sad: 420, neutral: 120 }; // Quiet after a sentence, in milliseconds.
const moodAt = (position) => (settings.moods && moods.get(sentences[position]?.block)) || "neutral";

function setPace() {
  // The voice keeps its pitch. A new clip starts at the default rate, so set both.
  audio.defaultPlaybackRate = audio.playbackRate = settings.speed * PACE[moodAt(current)];
}

const SAMPLE_MOODS = ["neutral", "calm", "tense", "calm", "joyful"]; // The sample book costs nothing, and nor does the device's voice.
async function feel(position) {
  const from = sentences[position]?.block;
  if (book.id === "sample") return SAMPLE_MOODS.forEach((mood, index) => moods.set(index, mood));
  if (settings.voice === "device" || instead) return;
  if (!settings.moods || moods.has(from + 2) || !blocks[from]) return;
  const next = blocks.map((_, index) => index).slice(from).filter((index) => !moods.has(index) && blocks[index].count).slice(0, 10);
  if (!next.length || (moods.has(from) && next[0] > from + 2)) return;
  for (const index of next) moods.set(index, "");
  const mine = blocks;
  try {
    const { moods: found } = await helper.moods(next.map((index) => sentences[blocks[index].first].paragraph.slice(0, 1400)));
    if (mine !== blocks) return;
    next.forEach((index, at) => moods.set(index, found[at]));
    setPace();
  } catch { /* Without moods the story is still read, at one pace. */ }
}

setSpeed(settings.speed);

/* Keep the screen on, and answer the buttons on headphones and lock screens. */
let awake = null;
async function stayAwake(on) {
  if (!on) {
    awake?.release().catch(() => {});
    awake = null;
  } else if (!awake && navigator.wakeLock) {
    awake = {}; // Asked for.
    awake = await navigator.wakeLock.request("screen").catch(() => null);
    if (!isPlaying()) stayAwake(false);
  }
}
document.addEventListener("visibilitychange", () => {
  awake = null; // The browser lets go of it when the tab is hidden.
  if (!document.hidden && isPlaying()) stayAwake(true);
});
function tellDevice() {
  if (!navigator.mediaSession || !window.MediaMetadata) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: chapterAt(current)?.title || book.title, artist: book.title, album: "Rebound" });
}
for (const [name, run] of Object.entries({
  play: () => !isPlaying() && toggle(), pause: () => isPlaying() && toggle(),
  previoustrack: () => goTo(current - 1), nexttrack: () => goTo(current + 1),
})) {
  try { navigator.mediaSession?.setActionHandler(name, () => book && run()); } catch { /* This browser does not know the button. */ }
}

/* Sleep timer */
let sleep = { until: "", at: 0, chapter: null };
function setSleep(until) {
  sleep = { until, at: Date.now() + Number(until) * 60_000, chapter: until === "chapter" ? chapterAt(place) : null };
  $("sleep").value = until;
}
$("sleep").addEventListener("change", () => setSleep($("sleep").value));
const timeToSleep = (next) => (sleep.until === "chapter" ? chapterAt(next) !== sleep.chapter : sleep.until && Date.now() >= sleep.at);

/* The device's own voice: free, and it needs no connection. */
let byDevice = false; // Is it reading now?
let instead = false; // Is it standing in for the storyteller, who has reached a limit?
function useDevice() {
  if (settings.voice !== "device" && !instead) return false;
  if (deviceVoice(book.language)) return true;
  notice("This device has no voice for this language, so the storyteller is reading.");
  return false;
}
async function speakByDevice(position) {
  const { text, key } = sentences[position];
  byDevice = true;
  loaded = position;
  audio.pause();
  setState("playing");
  const said = await utter(text, book.language, {
    rate: settings.speed * PACE[moodAt(position)],
    onword: (at) => followVoice(at / text.length),
  });
  if (byDevice && said && sentences[current]?.key === key && state === "playing") advance();
}

/** One sentence's narration, from this browser if it was heard before. */
function clipOf(position) {
  const { text } = sentences[position];
  if (book.id === "sample") return request(`sample/${position}.mp3`).then((response) => response.blob());
  return clipFor(text, book.language);
}

/** The first unread scan between this sentence and the next one, if there is one. */
const scanAfter = (position) => blocks
  .slice(sentences[position].block + 1, (sentences[position + 1]?.block ?? blocks.length) + 1).find(({ unread }) => unread);

/** Go on with the next sentence, or wait while the page it is on is read. refill() comes back here. */
function listenAfterScan(position) {
  const scan = scanAfter(position);
  if (!scan) {
    listenOn = "";
    if (sentences[position + 1]) speak(position + 1);
    else finish();
    return;
  }
  listenOn = sentences[position].key;
  loaded = -1;
  setState("loading");
  $("audio-message").textContent = "Reading the next page…";
  aloud("Reading the next page.");
  if (!scanning) readAhead(wanted(book, scan.source, scan.source));
}

function finish() {
  done = true;
  keepPlace();
  stop();
  current = -1;
  markCurrent();
  announce("The end.");
  aloud("The end.");
}

async function speak(position) {
  const sentence = sentences[position];
  if (!sentence) return;
  rebound.close();
  $("audio-message").textContent = "";
  current = place = position;
  if (onShow(position)) markCurrent();
  else turnTo(sentence.leaf);
  keepPlace();
  if ($("story").contains(document.activeElement)) sentence.span?.focus({ preventScroll: true });
  if (!paper) sentence.span.scrollIntoView({ block: "nearest", behavior: calm.matches ? "auto" : "smooth" });

  loaded = -1;
  if (byDevice) hushDevice();
  byDevice = false;
  tellDevice();
  feel(position);
  setPace();
  if (useDevice()) return speakByDevice(position);
  setState("loading");
  if (!allowed) {
    allowed = true;
    audio.src = SILENCE;
    audio.play().catch(() => {});
  } else {
    audio.pause();
  }
  const { key } = sentence;
  let clip;
  try {
    clip = await clipOf(position);
  } catch (error) {
    if (sentences[current]?.key === key && loaded < 0 && state !== "idle") {
      if ((error.status === 429 || !navigator.onLine) && deviceVoice(book.language)) {
        instead = true;
        notice(`${error.message} Your device’s own voice is reading now.`);
        announce("Your device’s own voice is reading now.");
        return speak(current);
      }
      setState("idle");
      aloud(error.message);
      $("audio-message").textContent = error.message;
      announce(error.message);
    }
    return;
  }
  // The reader chose another sentence, stopped, or closed the book while it was on its way.
  if (sentences[current]?.key !== key || loaded >= 0 || state === "idle") return;
  if (clipUrl) URL.revokeObjectURL(clipUrl);
  clipUrl = URL.createObjectURL(clip);
  loaded = current;
  audio.src = clipUrl;
  if (state === "loading") play();
}

function play() {
  audio.play().catch((error) => {
    // AbortError: another sentence or a pause took over. Load errors arrive below.
    if (error.name === "NotAllowedError") setState("paused");
  });
}

audio.addEventListener("playing", () => {
  if (loaded < 0) return; // Only the silence.
  setState("playing");
  // Fetch the next one early, so there is no gap. Any problem is shown when its turn comes.
  if (sentences[current + 1] && !scanAfter(current)) clipOf(current + 1).catch(() => {});
});
audio.addEventListener("waiting", () => { if (state === "playing" && loaded >= 0) setState("loading"); });
// A sentence can run on to the next page. Turn when the voice gets there.
audio.addEventListener("timeupdate", () => {
  if (loaded >= 0 && !byDevice && audio.duration) followVoice(audio.currentTime / audio.duration);
});
/** share: how much of the sentence has been said, from 0 to 1. */
function followVoice(share) {
  const parts = paper?.where(current)?.parts;
  if (!parts?.length || state !== "playing") return;
  const part = parts.findLast((each) => share >= each.share);
  if (part && part.leaf > Math.max(...visible())) turnTo(part.leaf);
}
audio.addEventListener("ended", () => {
  if (loaded >= 0 && !byDevice) advance();
});

/** A sentence has been read. Go on with the next one. */
async function advance() {
  const next = current + 1;
  const same = () => current === next - 1 && state === "playing";
  if (sleep.until && timeToSleep(next)) {
    setSleep("");
    if (sentences[next]) place = next;
    letGo();
    keepPlace();
    announce("The sleep timer stopped the story. Your place is kept.");
    return;
  }
  if (scanAfter(current)) return listenAfterScan(current);
  if (paper && sentences[next] && !onShow(next)) {
    // Let the page land before the voice goes on.
    await turnTo(sentences[next].leaf);
    if (!same()) return;
  }
  if (!sentences[next]) return finish();
  // A storyteller takes a breath, and a longer one between paragraphs and after a title.
  const { block } = sentences[current];
  const breath = REST[moodAt(current)] + (sentences[next].block === block ? 0 : blocks[block].kind === "title" ? 450 : 260);
  await new Promise((done) => setTimeout(done, breath / settings.speed));
  if (same()) speak(next);
}
audio.addEventListener("error", () => {
  if (!audio.getAttribute("src") || loaded < 0) return; // Cleared by stop(), or only the silence.
  setState("idle");
  $("audio-message").textContent = "This sentence could not be played. Please try again.";
});

function toggle() {
  if (listenOn) return stop();
  if (isPlaying()) {
    if (byDevice) hushDevice();
    audio.pause();
    setState("paused");
  } else if (state === "paused") {
    if (byDevice) return speak(current);
    if (loaded !== current) return speak(current);
    setState("loading");
    play();
  } else {
    speak(anchor());
  }
}
$("play").addEventListener("click", toggle);

/** Move to a sentence. While the story is being read, the voice moves too. */
function goTo(position) {
  if (isPlaying()) speak(position);
  else select(position);
}

/* --- Speaking to the book, and eyes-free mode --- */

/** Any text as sound, paid for once. */
const clipFor = (text, language) => library.clip(text, language, () => send("/api/speech", { text, language }).then((response) => response.blob()));

/** In eyes-free mode nothing may happen in silence. */
function aloud(text) {
  if (ears.isOpen()) say(text, "en-IN", { clip: clipFor });
}

const story = createStory({
  book: () => book, sentences: () => sentences, chapters: () => chapters, languages, jump, goToPage, announce, pageOf, hearButton,
  // Everything on the open pages can be seen, so it counts as read. A listener has only got as far as the voice.
  last: () => (ears.isOpen() || !visible().length ? (visible().length ? anchor() : -1) : sentences.findLastIndex((_, position) => onShow(position))),
  place: () => place, pages: total, visible: () => visible().length, pictures: readButtons,
  startTalking: () => ears.startTalking(), stopTalking: () => ears.stopTalking(), onShow,
  test: (area) => story.show(area, async () => {
    const words = (await rebound.test()) ? "" : "There is not enough story yet to ask about.";
    if (!words) openHelp(false);
    return { parts: words ? [make("p", words, "answer")] : [], spoken: words };
  }),
});

const rebound = createRebound({
  question: story.oneQuestion, jump, listen: speak, pageOf, answered: () => { toAsk = false; }, low: (position) => Boolean(paper?.low(position)), announce, home: () => $("story"),
  quiet: () => !$("reader").hidden && state === "idle" && !ears.isOpen() && !ears.chatting() && !document.querySelector("dialog[open]"),
});

const inWords = async (question, language) => {
  const found = await question;
  return found ? { text: found, language } : { text: "I can’t tell from this page.", language: "en-IN" };
};
const line = () => sentences[anchor()];
/** Do something with the words the reader selected, or with their line. */
const withThis = (work) => {
  const range = visible().length ? chosenRange() : null;
  return range ? work(range) : "Open the book first, then ask again.";
};
const aboutThis = async (work) => {
  const range = visible().length ? chosenRange() : null;
  return range ? work(askAbout(range)) : { text: "Open the book first, then ask again.", language: "en-IN" };
};

const ears = createListening({
  playing: isPlaying, pause: () => { if (isPlaying()) toggle(); },
  play: () => speak(current >= 0 ? current : anchor()),
  sentence: (step) => (sentences[anchor() + step] ? speak(anchor() + step) : false),
  paragraph(step) {
    const { first, count } = blocks[line().block];
    const before = blocks.slice(0, line().block).findLast((block) => block.count);
    // Going back from inside a paragraph goes to its start.
    const to = step > 0 ? first + count : anchor() > first ? first : before?.first ?? -1;
    return sentences[to] ? speak(to) : false;
  },
  page(step) {
    const playing = isPlaying();
    if (!canTurn(step)) return false;
    turnBy(step);
    if (playing && sentences.some((_, position) => onShow(position))) return speak(anchor());
    aloud(pagesInWords());
  },
  chapter(step) {
    const next = step > 0 ? chapters.find(({ position }) => position > anchor()) : null;
    return next ? speak(next.position) : false;
  },
  goToPage, pages: total, where: whereAmI, clip: clipFor,
  explain: () => aboutThis((text) => inWords(helper.help({ action: "explain", ...text, ...languages() }).then(({ answer }) => answer), languages().helpLanguage)),
  simplify: () => aboutThis((text) => inWords(helper.help({ action: "simplify", ...text, ...languages() }).then(({ answer }) => answer), book.language)),
  translate: (into) => aboutThis(({ text }) => {
    const { language, helpLanguage } = languages();
    const to = into || helpLanguage;
    if (to === language) return { text: "Into which language? Say, for example: translate this into Hindi.", language: "en-IN" };
    return inWords(helper.translate({ text, language, helpLanguage: to }).then(({ answer }) => answer), to);
  }),
  summarise: () => {
    const text = textOnShow();
    if (!text) return inWords("");
    return inWords(helper.help({ action: "summarise", text, paragraph: text, ...languages() }).then(({ answer }) => answer), languages().helpLanguage);
  },
  recap: () => inWords(story.recap().then((points) => points.join(" ")), languages().helpLanguage),
  async ask(question, language) {
    if (!ears.isOpen() && !ears.chatting()) {
      openHelp(true);
      showTab("story");
      $("question").value = question;
      story.ask(question, language);
      return { text: "", language: "en-IN" };
    }
    const found = await story.answer(question, language);
    return found ? { text: found.text, language: language || languages().helpLanguage } : { text: story.NOT_YET, language: "en-IN" };
  },
  // Spoken words never take something away by surprise: only “remove” does.
  highlight: (pen) => withThis((range) => highlightRange(range, pen || settings.pen)),
  unhighlight: () => withThis(clearRange),
  bookmark: () => withThis(({ from }) => bookmarkLine(from.i)),
  unbookmark: () => (bookmarksHere().length ? toggleBookmark() : "There is no bookmark on this page."),
  undo: undoLast,
  note: (text) => withThis(({ from: { i } }) => {
    const { key } = sentences[i];
    beforeChange();
    notes[key] = notes[key] ? `${notes[key]}\n${text}` : text;
    keptChanged();
    return `Note saved: ${text}`;
  }),
  announce,
  /** Light the words that “this” means while the reader talks, and give them back. */
  about(on) {
    if (!on) {
      if (!selected) paper?.choose(null);
      return "";
    }
    const range = visible().length ? chosenRange() : null;
    if (range) paper?.choose(range);
    return range ? textOf(range) : "";
  },
  speed: changeSpeed,
  show(text, language, brief) {
    if (!text) return;
    if (brief) return toast(text);
    openHelp(true);
    showTab("word");
    const said = make("p", text, "answer");
    said.lang = language;
    const card = make("div", "", "card");
    card.append(said);
    $("panel").replaceChildren(card);
    announce(text);
  },
  help: () => showMore(true), leave: () => setWhole(false),
  talking(on) {
    const button = $("talk");
    if (!button) return;
    button.textContent = on ? "Stop and send" : "Speak";
    if (on) button.dataset.on = "1";
    else delete button.dataset.on;
  },
  unlock,
  /** Is it time to ask about the last visit? It says so once. */
  due() {
    rebound.close();
    const due = toAsk;
    toAsk = false;
    return due;
  },
  question: async () => (visible().length ? story.oneQuestion(true) : null),
  check: ({ question, answer, line: shows }, reply) => helper.check({ question, answer, line: shows, reply }),
  pageOf: (position) => pageOf(position) + 1, language: () => book.language,
  lineClip: (position) => (settings.voice === "device" ? Promise.reject(new Error()) : clipOf(position)),
  /** Turn to a line, and give back the way to where the reader was. */
  turnBack(position) {
    const from = anchor();
    jump(position);
    return () => {
      jump(from);
      forgetOldPlace();
    };
  },
  async remember() {
    if (!(await rebound.test())) toast("There is not enough story yet to ask about.");
  },
  known() {
    const known = settings.knowsEyes;
    settings.knowsEyes = true;
    remember("settings", settings);
    return known;
  },
  closed: () => focusStory(),
});
/** Phones allow sound only from a tap. */
function unlock() {
  if (allowed) return;
  allowed = true;
  audio.src = SILENCE;
  audio.play().catch(() => {});
}
// From the landing page, straight into the sample story without a screen.
for (const link of document.querySelectorAll(".listen-now")) link.addEventListener("click", () => {
  unlock();
  tone("done");
  if (deviceVoice("en-IN")) utter("Opening the sample story.", "en-IN");
  eyesNext = true;
});
for (const button of document.querySelectorAll(".open-eyes")) button.addEventListener("click", () => {
  if ($("more").open) $("more").close();
  ears.open();
});
$("skip").addEventListener("click", () => focusStory());

/* --- Full screen --- */

let whole = false;
let resting = 0;
function setWhole(on) {
  if (on === whole) return;
  whole = on;
  $("reader").classList.toggle("whole", on);
  paper?.fill(on);
  for (const button of document.querySelectorAll(".full")) button.textContent = on ? "Leave full screen" : "Full screen";
  // An iPhone has no full screen for pages, but the book can still fill the window.
  if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (on) showKit(settings.kit ?? !narrow.matches);
  else $("reader").classList.remove("resting");
  focusStory(); // The button that was pressed is hidden now.
  if (book) announce(on ? "Full screen. The reading tools are in the corner. Press Escape to leave." : "Full screen is off");
}
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) setWhole(false); });
for (const button of document.querySelectorAll(".full")) button.addEventListener("click", () => {
  if ($("more").open) $("more").close();
  setWhole(!whole);
});
/** Only the pointer hides while it rests. Nothing slides in or out over the page. */
document.addEventListener("pointermove", () => {
  if (!whole) return;
  $("reader").classList.remove("resting");
  clearTimeout(resting);
  resting = setTimeout(() => $("reader").classList.toggle("resting", whole), 2600);
});

/* The tools in the corner. Each presses its twin in the bars and copies how that looks. */
const twins = [...document.querySelectorAll("#kit [data-for]")].map((button) => [button, document.querySelector(button.dataset.for)]);
/** The button the reader can see: in full screen, the one in the corner. */
function seen(button) {
  return (whole && twins.find(([, twin]) => twin === button)?.[0]) || button;
}
function showKit(open) {
  $("kit").classList.toggle("open", open);
  $("kit-toggle").setAttribute("aria-expanded", open);
  $("kit-toggle").title = $("kit-toggle").ariaLabel = open ? "Hide the tools" : "Reading tools";
}
$("kit-toggle").addEventListener("click", () => {
  settings.kit = !$("kit").classList.contains("open");
  remember("settings", settings);
  showKit(settings.kit);
});
for (const [button, twin] of twins) {
  const named = button.ariaLabel;
  const copy = () => {
    button.title = button.ariaLabel = named || twin.ariaLabel || twin.textContent.trim();
    for (const name of ["aria-pressed", "aria-expanded", "aria-disabled", "data-colour"]) {
      if (twin.hasAttribute(name)) button.setAttribute(name, twin.getAttribute(name));
      else button.removeAttribute(name);
    }
    button.disabled = Boolean(twin.disabled);
  };
  copy();
  new MutationObserver(copy).observe(twin, { attributes: true, childList: true, subtree: true, characterData: true });
  button.addEventListener("click", () => twin.click());
}
$("kit-look").title = $("kit-look").ariaLabel;
$("kit-look").addEventListener("click", (event) => {
  const lights = make("div", "", "lights");
  lights.role = "group";
  lights.ariaLabel = "Reading light";
  for (const known of document.querySelectorAll("#looks [data-choice]")) {
    const button = known.cloneNode(true);
    button.addEventListener("click", () => {
      known.click();
      for (const other of lights.children) other.setAttribute("aria-pressed", other === button);
    });
    lights.append(button);
  }
  const sizes = make("div", "", "row-of");
  for (const known of [$("smaller"), $("larger"), document.querySelector("#looks .speed")]) {
    const button = make("button", known.textContent);
    if (known.ariaLabel) button.ariaLabel = known.ariaLabel;
    button.addEventListener("click", () => {
      known.click();
      button.textContent = known.textContent;
    });
    sizes.append(button);
  }
  openMenu("Light, size and speed", [lights, sizes], { ...beside(event.currentTarget), focus: !event.detail });
});

/** A short message over the book. It is announced too, so nobody has to catch it. */
function toast(text, canUndo = false) {
  announce(text);
  $("toast-text").textContent = text;
  $("undo").hidden = !canUndo || !undo.length;
  $("toast").hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { $("toast").hidden = true; }, 3000 + text.length * 45);
}

$("undo").addEventListener("click", () => toast(undoLast()));

/* --- More --- */

function showMore(shortcuts = false) {
  $("shortcuts").open = shortcuts;
  $("sleep").value = sleep.until;
  if (!$("more").open) $("more").showModal();
  if (shortcuts) $("shortcuts").querySelector("summary").focus();
}
for (const button of document.querySelectorAll(".more")) button.addEventListener("click", () => showMore());
$("more-close").addEventListener("click", () => $("more").close());
$("more").addEventListener("click", (event) => { if (event.target === $("more")) $("more").close(); }); // Outside it.
$("voice").value = settings.voice;
$("moods").checked = settings.moods;
$("keys").checked = settings.keys;
$("rebounds").checked = settings.rebounds;
$("voice").addEventListener("change", () => {
  settings.voice = $("voice").value;
  instead = false;
  remember("settings", settings);
  if (book && settings.voice === "device" && !deviceVoice(book.language)) announce("This device has no voice for this language.");
  if (isPlaying()) speak(current);
});
for (const name of ["moods", "keys", "rebounds"]) $(name).addEventListener("change", () => {
  settings[name] = $(name).checked;
  remember("settings", settings);
  if (name === "moods") setPace();
});

/* --- Keyboard --- */

/** Keys that work anywhere in the reader. They can be turned off, for screen readers and voice control. */
const KEYS = {
  f: () => setWhole(!whole), e: () => ears.open(), "?": () => showMore(true),
  r: () => ears.does("repeat"), w: () => toast(whereAmI()), x: () => ears.does("explain"),
  s: () => ears.does("summarise"), c: () => ears.does("recap"), b: () => toast(toggleBookmark(), true), u: () => toast(undoLast()), g: () => $("marker").click(),
  h() {
    if (!selected) return toast(highlight(anchor(), marks.get(anchor()) || settings.pen), true);
    const range = selected;
    closeMenu();
    paint(range);
  },
  n: () => writeNote(line()?.key), "+": () => toast(changeSpeed(1)), "=": () => toast(changeSpeed(1)), "-": () => toast(changeSpeed(-1)),
};

document.addEventListener("keydown", (event) => {
  if (book && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !event.shiftKey && undo.length
    && !document.querySelector("dialog[open]") && !document.activeElement.matches("textarea, input, select")) {
    event.preventDefault();
    return toast(undoLast());
  }
  if (!book || document.querySelector("dialog[open]") || event.ctrlKey || event.metaKey || event.altKey) return;
  const focused = document.activeElement;
  if (event.key === "Escape" && !$("note-box").hidden) return closeNote();
  if (focused.matches("textarea, input, select") && event.key !== "Escape") return;
  if (event.key === " " && !focused.closest("button, a, input, summary")) {
    event.preventDefault();
    if (!event.repeat) toggle();
  }
  if (event.key === "Escape") {
    if (ears.chatting()) return ears.endChat();
    if (closeMenu(true)) return dropRange();
    if (marking) return setMarking(false);
    if ($("help").classList.contains("open")) return $("help-close").click();
    if (whole) return setWhole(false);
  }
  const key = event.key.toLowerCase();
  const inLine = focused.classList.contains("sentence");
  if (key === "v" && settings.keys) {
    if (!event.repeat && !ears.chatting()) ears.startTalking();
    return;
  }
  // On a line, H, N and B work even when the other keys are off, as they cannot clash there.
  if (KEYS[key] && (settings.keys || (inLine && "hnb".includes(key)))) {
    event.preventDefault(); // Or the letter would land in the note.
    if (!event.repeat || "+=-".includes(key)) KEYS[key]();
    return;
  }
  if (zoom > 1 && !inLine && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    event.preventDefault();
    return paper.pan(0, event.key === "ArrowDown" ? 0.35 : -0.35);
  }
  const direction = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (event.key === "PageDown" || event.key === "PageUp") {
    event.preventDefault();
    return turnBy(event.key === "PageDown" ? 1 : -1);
  }
  if (!focused.classList.contains("sentence")) {
    if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && !focused.closest("input, #steps")) turnBy(direction);
    return;
  }
  // The keys below work only while a sentence has focus, so they cannot clash with a screen reader.
  const position = Number(focused.dataset.position);
  if (direction && event.shiftKey) {
    event.preventDefault();
    stepWord(focused, direction);
  } else if (direction && sentences[position + direction]) {
    event.preventDefault();
    chooseWord(null);
    goTo(position + direction);
    sentences[position + direction].span?.focus({ preventScroll: true });
  }
  if (event.key === "Enter") speak(position);
  if (key === "m") {
    const word = focused.querySelector(".chosen");
    if (word) explain(word.textContent, position);
    else announce("Choose a word first, with Shift and an arrow key.");
  }
});

function stepWord(span, by) {
  const words = [...span.querySelectorAll(".word")];
  const at = words.indexOf(span.querySelector(".chosen"));
  const next = words[at < 0 ? (by > 0 ? 0 : words.length - 1) : at + by];
  if (!next) return;
  chooseWord(next);
  announce(next.textContent);
}
// After a mouse click, let Space mean play or pause rather than press again.
$("reader").addEventListener("click", (event) => {
  if (event.detail > 0) event.target.closest("button")?.blur();
});

showPen();
openBook();
