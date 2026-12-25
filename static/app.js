import * as helper from "./help.js";
import * as library from "./library.js";
import { add, compose, fileOf, readScans, request, send, wanted } from "./shelf.js";

const $ = (id) => document.getElementById(id);

function announce(message) {
  $("announce").textContent = message;
}

function show(view) {
  for (const id of ["home", "add", "wait", "reader"]) $(id).hidden = id !== view;
}

/** Remember something in this browser. Private windows may refuse; reading still works. */
function remember(key, value) {
  try { localStorage.setItem(`rebound:${key}`, JSON.stringify(value)); } catch { /* As above. */ }
}
function recall(key) {
  try { return JSON.parse(localStorage.getItem(`rebound:${key}`)); } catch { return null; }
}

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
  const file = $("file").files[0];
  $("add-error").textContent = file ? "" : "Please choose a file first.";
  if (!file) return;

  const thisVisit = visit;
  $("add-button").disabled = true;
  $("add-button").textContent = "Opening…";
  announce("Opening your file");
  try {
    const id = await add(file, new FormData(event.target).get("language"), (done, total) => {
      $("add-button").textContent = `Opening page ${done} of ${total}…`;
    });
    if (thisVisit !== visit) return showShelf(); // They went elsewhere; the book is on the shelf.
    location.hash = id;
    event.target.reset();
  } catch (error) {
    $("add-error").textContent = error.message;
  } finally {
    $("add-button").disabled = false;
    $("add-button").textContent = "Open as a book";
  }
});

/** The books kept in this browser. */
async function showShelf() {
  const books = await library.all();
  $("shelf").hidden = !books.length;
  $("shelf-list").replaceChildren(...books.map((kept) => {
    const item = make("li");
    const link = make("a", kept.title);
    link.href = `#${kept.id}`;
    link.lang = kept.language;
    const button = make("button", "Remove", "line-button");
    button.ariaLabel = `Remove ${kept.title}`;
    button.addEventListener("click", async () => {
      if (!confirm(`Remove “${kept.title}” from this browser? Its highlights go too. The file on your device stays.`)) return;
      await library.remove(kept.id);
      try { localStorage.removeItem(`rebound:${kept.id}`); } catch { /* As above. */ }
      await showShelf();
      announce("Book removed");
      ($("shelf-list").querySelector("a") || $("file")).focus();
    });
    item.append(link, make("span", kept.pages.length === 1 ? "1 page" : `${kept.pages.length} pages`, "note"), button);
    return item;
  }));
}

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
  $("wait-bar").hidden = $("wait-again").hidden = false;
  (failed ? $("wait-bar") : $("wait-again")).hidden = true;
}

/** Show the landing page or the Add screen, and put a screen reader at its heading. */
function showPlain(view, section) {
  const moved = [...document.querySelectorAll("#add, #wait, #reader, #home")].some((other) => other.id !== view && !other.hidden);
  show(view);
  const part = section ? $(section) : null;
  if (part) return part.scrollIntoView();
  if (moved) {
    scrollTo(0, 0);
    $(view).querySelector("h1").focus({ preventScroll: true });
  }
}

async function openBook() {
  const id = decodeURIComponent(location.hash.slice(1));
  const thisVisit = ++visit;
  stop();
  finishTurn();
  paper?.close();
  book = null;
  document.title = "Rebound";
  if (id === "add") {
    showShelf();
    return showPlain("add");
  }
  if (!id || $("home").querySelector(`section[id="${CSS.escape(id)}"]`)) return showPlain("home", id);

  let found;
  try {
    found = id === "sample" ? await (await request("sample/story.json")).json() : await library.get(id);
  } catch (error) {
    if (thisVisit === visit) showWaiting("The sample story did not open", error.message, true);
    return;
  }
  if (thisVisit !== visit) return;
  if (!found) {
    return showWaiting("This book is not in this browser", "Books stay in the browser where they were added. Add the file again to read it here.", true);
  }
  if (id !== "sample") {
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
  startReading(found);
}
addEventListener("hashchange", openBook);

/* --- The book --- */

let sentences = []; // Every sentence in the book: { key, text, paragraph, source, block, span, leaf, end }
let blocks = []; // Every title and paragraph: { kind, source, note, unread, first, count }
let current = -1; // Position in sentences.
let place = 0; // The sentence that says where the reader is.
let marks = new Set(); // Highlighted positions.

// There are two views of the book. The real book (book.js) draws paper, and #story holds only the
// text of the pages on show, for keyboards and screen readers. When 3D cannot start, the plain
// reader shows #story itself: the whole story in one row of columns, each a leaf wide.
let paper = null; // The real book, or null for the plain reader.
let leaf = 0; // Plain reader: the first leaf on show.
let leaves = 1;
let leafWidth = 0;
const across = () => ($("book").classList.contains("single") ? 1 : 2);
const total = () => (paper ? paper.total() : leaves);
const visible = () => (paper ? paper.visible() : [leaf, leaf + 1].slice(0, across()).filter((number) => number < leaves));
const startsHere = (position) => visible().includes(sentences[position]?.leaf);
const onShow = (position) => visible().some((number) => sentences[position]?.leaf <= number && sentences[position].end >= number);

async function startReading(found) {
  const thisVisit = visit;
  ({ sentences, blocks } = compose(found));
  book = found;
  document.title = `${book.title} · Rebound`;
  $("book-title").textContent = book.title;
  $("book-title").lang = $("story").lang = book.language;
  notice(book.loose ? "This browser would not save this book. It will be gone when you close this page." : "");
  $("original-button").hidden = found.id === "sample";
  if (found.id === "sample" && !$("original").hidden) $("original-button").click();

  const kept = recall(book.id) || {};
  marks = new Set((kept.marks || []).map(positionOf).filter((position) => sentences[position]));
  current = -1;
  leaf = 0;
  chosen = null;
  place = positionOf(kept.place ?? 0) ?? 0;
  show("reader");
  showTab("word");
  await openPaper(place === 0);
  if (thisVisit !== visit) return;
  if (!paper) startPlain();
  scrollTo(0, 0);
  $("story").focus({ preventScroll: true });
  announce("Your book is ready. Press Space to listen.");
}

function notice(text) {
  $("book-notice").textContent = text;
  $("book-notice").hidden = !text;
}

/** Where a saved place or highlight is now. Older ones were saved as plain positions. */
function positionOf(key) {
  if (typeof key === "number") return sentences[key] ? key : undefined;
  const found = sentences.findIndex((sentence) => sentence.key === key || sentence.also === key);
  return found < 0 ? undefined : found;
}

let scanning = false;
let scanAgain = 0; // After a problem, wait until this time before trying by itself.

/** Read scanned pages that are on show or close ahead, then put them into the book. */
async function readAhead(forced) {
  if (scanning || !book || book.id === "sample" || (!forced && Date.now() < scanAgain)) return;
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
  }
  await refill();
}

/** Newly read pages change the list of sentences, so find the reader's place and highlights again. */
async function refill() {
  const keyOf = (position) => sentences[position]?.key;
  const at = pageOnShow();
  const onlyNote = visible().length && !sentences.some((_, position) => onShow(position));
  const [placeKey, currentKey, chosenKey] = [place, current, chosen?.position].map(keyOf);
  const markKeys = [...marks].map(keyOf);
  const closed = Boolean(paper?.closed());
  ({ sentences, blocks } = compose(book));
  marks = new Set(markKeys.map(positionOf).filter((position) => position !== undefined));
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
      paper = createBook($("paper"), { change: arrive, tap: tapWord, hand: letGo, lost: losePaper });
    }
    if (!paper) return;
    paper.sound(settings.sound);
    paper.light(settings.light);
    await fillPaper(closed);
  } catch (error) {
    console.error("The 3D book could not start:", error);
    paper = null;
  }
}

async function fillPaper(closed) {
  paper.highlights(marks);
  await paper.open({
    title: book.title, language: book.language,
    blocks: blocks.map(({ kind, source, note, first, count }, index) => ({
      kind, source, index,
      sentences: note ? [{ position: null, text: note }]
        : sentences.slice(first, first + count).map(({ text, source: from }, s) => ({ position: first + s, text, source: from })),
    })),
  }, textSize(), place, closed);
}

function startPlain() {
  $("reader").classList.remove("real");
  fillStory(blocks.keys(), () => true);
  layOut();
}

function losePaper() {
  paper = null;
  if (book) startPlain();
}

/** Put blocks into #story, with only the sentences wanted. */
function fillStory(wantedBlocks, wanted) {
  const hadFocus = $("story").contains(document.activeElement);
  $("story").replaceChildren(...[...wantedBlocks].map((index) => {
    const { kind, source, note, first, count } = blocks[index];
    const block = make(kind === "title" ? "h2" : "p", note, note ? "empty" : "");
    block.dataset.source = source;
    if (note) block.lang = "en";
    for (let position = first; position < first + count; position++) {
      if (!wanted(position)) continue;
      const span = sentences[position].span = make("span", "", "sentence");
      span.dataset.position = position;
      span.classList.toggle("marked", marks.has(position));
      let start = 0;
      for (const { text, isWord } of helper.words(sentences[position].text, book.language)) {
        const piece = isWord ? make("span", text, "word") : text;
        if (isWord) piece.dataset.start = start;
        start += text.length;
        span.append(piece);
      }
      block.append(span, " ");
    }
    return block;
  }));
  if (hadFocus) (sentences[anchor()]?.span || $("story")).focus({ preventScroll: true });
}

function keepPlace() {
  remember(book.id, { marks: [...marks].map((position) => sentences[position].key), place: sentences[place]?.key ?? 0 });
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
  if (tab !== "word") showTab(tab);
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
  const [first, second] = visible();
  if (first === undefined) announce("The book is closed.");
  else announce(second ? `Pages ${first + 1} and ${second + 1} of ${total()}` : `Page ${first + 1} of ${total()}`);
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
  $("mark").textContent = marks.has(anchor()) ? "Remove highlight" : "Highlight line";
}

/** Choose a sentence. Listen will start here. */
function select(position) {
  if (!sentences[position]) return;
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
const settings = { light: "lamp", size: 0, sound: true, speed: 1, helpLanguage: "", ...recall("settings") };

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
  for (const button of document.querySelectorAll(".paper-sound")) button.textContent = on ? "Page sound on" : "Page sound off";
  remember("settings", settings);
}
for (const button of document.querySelectorAll(".paper-sound")) button.addEventListener("click", () => setSound(!settings.sound));
setSound(settings.sound);

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
function setSpeed(speed) {
  settings.speed = SPEEDS.includes(speed) ? speed : 1;
  // The voice keeps its pitch. A new clip starts at the default rate, so set both.
  audio.defaultPlaybackRate = audio.playbackRate = settings.speed;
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

const textSize = () => settings.size || (narrow.matches ? 21 : 25);

function setSize(size) {
  settings.size = Math.min(34, Math.max(19, size));
  remember("settings", settings);
  layOut();
  announce(`Text size ${settings.size}`);
}
$("smaller").addEventListener("click", () => setSize(Math.max(20, textSize() - 2)));
$("larger").addEventListener("click", () => setSize(textSize() + 2));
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
  $("help-button").focus();
});

const languages = () => ({ language: book.language, helpLanguage: settings.helpLanguage || book.language });
$("help-language").addEventListener("change", () => {
  settings.helpLanguage = $("help-language").value;
  remember("settings", settings);
  if (tab === "word" && chosen) showMeaning();
});

const voices = ["en-IN", "hi-IN", "mr-IN"];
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
      const clip = await library.clip(text, language, () => send("/api/speech", { text, language }).then((response) => response.blob()));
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
async function answerIn(title, question, spoken, written) {
  const mine = ++asked;
  const card = make("div", "", "card");
  if (title) {
    const heading = make("h2", title);
    heading.lang = book.language;
    card.append(heading);
    if (voices.includes(book.language)) card.append(hearButton(`“${title}”`, title, book.language));
  }
  const answer = make("p", "Looking…", "answer");
  card.append(answer);
  $("panel").replaceChildren(card);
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
      if (!title && voices.includes(written) && text.length <= 600) card.append(hearButton("this answer", text, written));
    }
  } catch (error) {
    if (mine !== asked) return;
    answer.textContent = error.message;
  }
  announce(`${spoken} ${answer.textContent}`);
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
  if (!button || !sentence) return;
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
  $("help-in").hidden = name === "marks";
  $("help-language").value = languages().helpLanguage;
  if (name === "word") {
    if (chosen) return showMeaning();
    $("panel").replaceChildren(make("p", "Tap a word in the book to see what it means here."));
  } else if (name === "page") {
    const button = make("button", visible().length === 1 ? "Summarise this page" : "Summarise these pages", "line-button");
    button.addEventListener("click", () => {
      const text = sentences.filter((_, position) => onShow(position)).map((sentence) => sentence.text).join(" ");
      if (!text) return $("panel").replaceChildren(make("p", "There is no text here to summarise."));
      answerIn("", () => helper.help({ action: "summarise", text, paragraph: text, ...languages() }), "In short:", languages().helpLanguage);
    });
    $("panel").replaceChildren(button);
  } else {
    const list = [...marks].sort((a, b) => a - b).map((position) => {
      const { text, leaf: at } = sentences[position];
      const item = make("button", "", "card");
      const quote = make("span", text, "quote");
      quote.lang = book.language;
      item.append(quote, make("span", `Page ${at + 1}`, "note"));
      item.addEventListener("click", () => {
        openHelp(false);
        select(position);
        sentences[position].span?.focus({ preventScroll: true });
      });
      return item;
    });
    $("panel").replaceChildren(...(list.length ? list : [make("p", "Lines you highlight will wait for you here.")]));
  }
}
for (const button of document.querySelectorAll("[data-tab]")) button.addEventListener("click", () => showTab(button.dataset.tab));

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
function tapWord(position, offset) {
  select(position);
  const words = [...sentences[position].span.querySelectorAll(".word")];
  // Punctuation belongs to the word before it.
  const word = words.findLast((other) => Number(other.dataset.start) <= offset) || words[0];
  chooseWord(word);
  if (word) explain(word.textContent, position);
}

function explain(word, position) {
  select(position);
  chosen = { word, position };
  openHelp(true);
  showTab("word");
}

$("mark").addEventListener("click", () => {
  const position = anchor();
  if (!sentences[position]) return;
  if (!marks.delete(position)) marks.add(position);
  sentences[position].span?.classList.toggle("marked", marks.has(position));
  paper?.highlights(marks);
  announce(marks.has(position) ? "Highlighted" : "Highlight removed");
  markCurrent();
  keepPlace();
  showTab("marks");
});

$("story").addEventListener("click", (event) => {
  const span = event.target.closest(".sentence");
  // Leave the click alone when the reader is selecting text.
  if (!span || !getSelection().isCollapsed) return;
  const word = event.target.closest(".word");
  chooseWord(word);
  if (word) explain(word.textContent, Number(span.dataset.position));
  else select(Number(span.dataset.position));
});
// A phrase selected inside one sentence.
$("story").addEventListener("mouseup", () => {
  const selection = getSelection();
  const phrase = selection.toString().trim();
  const span = selection.anchorNode?.parentElement?.closest(".sentence");
  if (!phrase || phrase.length > 100 || !span?.contains(selection.focusNode)) return;
  chooseWord(null);
  explain(phrase, Number(span.dataset.position));
});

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
$("read-page").addEventListener("click", () => {
  const index = pageOnShow();
  if (scanning) return announce("Another page is being read. Please try again in a moment.");
  Object.assign(book.pages[index], { state: "scan", forced: true });
  $("read-page").hidden = true;
  notice("Reading this page…");
  announce("Reading this page");
  readAhead([index]);
});
$("original-button").addEventListener("click", () => {
  const open = $("original").hidden;
  $("original").hidden = !open;
  $("original-button").setAttribute("aria-expanded", open);
  $("spread").classList.toggle("beside", open);
  layOut();
});

/* --- Narration --- */

setSpeed(settings.speed);
let state = "idle"; // idle | loading | playing | paused
let loaded = -1; // The sentence whose clip is in the audio element.
let clipUrl = "";
let listenOn = ""; // Narration is waiting for the pages after the sentence with this key.
// Phones allow sound only from a tap, and a clip can arrive long after it. Playing silence in the tap itself opens the way.
const SILENCE = `data:audio/wav;base64,${btoa(`RIFF\x44\x03\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\x20\x03\0\0${"\x80".repeat(800)}`)}`;
let allowed = false;

function setState(next) {
  state = next;
  paper?.reading(next === "playing" || next === "loading");
  $("play").textContent = { idle: "Listen", loading: "Loading…", playing: "Pause", paused: "Continue" }[next];
}

function stop() {
  listenOn = "";
  loaded = -1;
  audio.pause();
  audio.removeAttribute("src");
  if (clipUrl) URL.revokeObjectURL(clipUrl);
  clipUrl = "";
  $("audio-message").textContent = "";
  setState("idle");
}

/** One sentence's narration, from this browser if it was heard before. */
function clipOf(position) {
  const { text } = sentences[position];
  if (book.id === "sample") return request(`sample/${position}.mp3`).then((response) => response.blob());
  const { language } = book;
  return library.clip(text, language, () => send("/api/speech", { text, language }).then((response) => response.blob()));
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
  if (!scanning) readAhead(wanted(book, scan.source, scan.source));
}

function finish() {
  stop();
  current = -1;
  markCurrent();
  announce("The end.");
}

async function speak(position) {
  const sentence = sentences[position];
  if (!sentence) return;
  $("audio-message").textContent = "";
  current = place = position;
  if (onShow(position)) markCurrent();
  else turnTo(sentence.leaf);
  keepPlace();
  if ($("story").contains(document.activeElement)) sentence.span?.focus({ preventScroll: true });
  if (!paper) sentence.span.scrollIntoView({ block: "nearest", behavior: calm.matches ? "auto" : "smooth" });

  loaded = -1;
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
      setState("idle");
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
  const parts = paper?.where(current)?.parts;
  if (loaded < 0 || !parts?.length || state !== "playing" || !audio.duration) return;
  const part = parts.findLast(({ share }) => audio.currentTime / audio.duration >= share);
  if (part && part.leaf > Math.max(...visible())) turnTo(part.leaf);
});
audio.addEventListener("ended", async () => {
  if (loaded < 0) return;
  const next = current + 1;
  if (scanAfter(current)) return listenAfterScan(current);
  if (paper && sentences[next] && !onShow(next)) {
    // Let the page land before the voice goes on.
    await turnTo(sentences[next].leaf);
    if (current !== next - 1 || state !== "playing") return;
  }
  if (sentences[next]) speak(next);
  else finish();
});
audio.addEventListener("error", () => {
  if (!audio.getAttribute("src") || loaded < 0) return; // Cleared by stop(), or only the silence.
  setState("idle");
  $("audio-message").textContent = "This sentence could not be played. Please try again.";
});

function toggle() {
  if (listenOn) return stop();
  if (state === "playing" || state === "loading") {
    audio.pause();
    setState("paused");
  } else if (state === "paused") {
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
  if (state === "playing" || state === "loading") speak(position);
  else select(position);
}

/* --- Keyboard --- */

document.addEventListener("keydown", (event) => {
  if (!book || event.ctrlKey || event.metaKey || event.altKey) return;
  const focused = document.activeElement;
  if (event.key === " " && !focused.closest("button, a, input")) {
    event.preventDefault();
    if (!event.repeat) toggle();
  }
  if (event.key === "Escape" && $("help").classList.contains("open")) return $("help-close").click();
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
  if (event.key.toLowerCase() === "h") {
    select(position);
    $("mark").click();
  }
  if (event.key.toLowerCase() === "m") {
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

openBook();
