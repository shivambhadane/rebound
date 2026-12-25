import * as helper from "./help.js";

const $ = (id) => document.getElementById(id);
const MAX_BYTES = 20 * 1024 * 1024;
const OFFLINE = "Rebound could not be reached. Check your connection and try again.";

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

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const narrow = matchMedia("(max-width: 820px)");

/** Fetch, or throw an Error whose message is written for the reader. */
async function request(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error(OFFLINE);
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw Object.assign(new Error(problem.message || "Something went wrong. Please try again."), { status: response.status });
  }
  return response;
}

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

function fileProblem(file) {
  if (!file) return "Please choose a file first.";
  if (file.size === 0) return "This file is empty. Please choose another one.";
  if (file.size > MAX_BYTES) return "This file is larger than 20 MB. Try fewer pages or a smaller photo.";
  return "";
}

$("add-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const problem = fileProblem($("file").files[0]);
  $("add-error").textContent = problem;
  if (problem) return;

  $("add-button").disabled = true;
  $("add-button").textContent = "Sending…";
  announce("Sending your file");
  try {
    const response = await request("/api/books", { method: "POST", body: new FormData(event.target) });
    location.hash = (await response.json()).id;
    event.target.reset();
    $("file").dispatchEvent(new Event("change"));
  } catch (error) {
    $("add-error").textContent = error.message;
  } finally {
    $("add-button").disabled = false;
    $("add-button").textContent = "Open as a book";
  }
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
  $("wait-bar").hidden = $("wait-again").hidden = false;
  (failed ? $("wait-bar") : $("wait-again")).hidden = true;
}

function progressText({ page_count: total, pages_done: done }) {
  if (total === 1) return "This usually takes a few seconds.";
  return done ? `${done} of ${total} pages done.` : `${total} pages to read. You can keep this open or come back to this link.`;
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
  if (id === "add") return showPlain("add");
  if (!id || $("home").querySelector(`section[id="${CSS.escape(id)}"]`)) return showPlain("home", id);

  while (thisVisit === visit) {
    let found;
    try {
      found = await (await request(id === "sample" ? "sample/story.json" : `/api/books/${encodeURIComponent(id)}`)).json();
    } catch (error) {
      if (thisVisit !== visit) return;
      if (error.status && error.status < 500) {
        return showWaiting("This book did not open", "It was not found. It may have been removed, or the link may be incomplete.", true);
      }
      showWaiting("Trying again", error.message, false);
    }
    if (thisVisit !== visit) return;
    if (found?.status === "ready") return startReading(found);
    if (found?.status === "failed") return showWaiting("This one did not work", found.message, true);
    if (found) {
      showWaiting(found.page_count === 1 ? "Reading your page" : "Reading your pages", progressText(found), false);
      if (found.page_count > 1 && found.pages_done) {
        $("wait-bar").max = found.page_count;
        $("wait-bar").value = found.pages_done;
      } else {
        $("wait-bar").removeAttribute("value");
      }
    }
    await new Promise((done) => setTimeout(done, 2000));
  }
}
addEventListener("hashchange", openBook);

/* --- The book --- */

let sentences = []; // Every sentence in the book: { url, text, paragraph, block, span, leaf, end }
let blocks = []; // Every title and paragraph: { kind, source, note, first, count }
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
  sentences = [];
  blocks = [];
  found.pages.forEach((page, source) => {
    page.paragraphs.forEach((paragraph, p) => {
      blocks.push({ kind: paragraph.kind, source, first: sentences.length, count: paragraph.sentences.length });
      paragraph.sentences.forEach((text, s) => sentences.push({
        text, paragraph: paragraph.sentences.join(" "), block: blocks.length - 1,
        url: found.id === "sample" ? `sample/${sentences.length}.mp3` : `/api/books/${found.id}/audio/${page.number}/${p}/${s}`,
      }));
    });
    if (!page.paragraphs.length) {
      const note = `No text was found on page ${page.number}. Press Original to check it.`;
      blocks.push({ kind: "empty", source, note, first: sentences.length, count: 0 });
    }
  });
  book = found;
  document.title = `${book.title} · Rebound`;
  $("book-title").textContent = book.title;
  $("book-title").lang = $("story").lang = book.language;
  $("book-notice").textContent = book.message || "";
  $("book-notice").hidden = !book.message;
  $("original-button").hidden = found.id === "sample";
  if (found.id === "sample" && !$("original").hidden) $("original-button").click();

  const kept = recall(book.id) || {};
  marks = new Set((kept.marks || []).filter((position) => sentences[position]));
  current = -1;
  leaf = 0;
  chosen = null;
  place = sentences[kept.place] ? kept.place : 0;
  show("reader");
  showTab("word");
  await openPaper(place === 0);
  if (thisVisit !== visit) return;
  if (!paper) startPlain();
  scrollTo(0, 0);
  $("story").focus({ preventScroll: true });
  announce("Your book is ready. Press Space to listen.");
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
    paper.highlights(marks);
    await paper.open({
      title: book.title, language: book.language,
      blocks: blocks.map(({ kind, source, note, first, count }) => ({
        kind, source,
        sentences: note ? [{ position: null, text: note }]
          : sentences.slice(first, first + count).map(({ text }, s) => ({ position: first + s, text })),
      })),
    }, textSize(), place, closed);
  } catch (error) {
    console.error("The 3D book could not start:", error);
    paper = null;
  }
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
  remember(book.id, { marks: [...marks], place });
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
    const shown = new Set(here.map((position) => sentences[position].block));
    fillStory(shown, onShow);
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
const settings = { light: "lamp", size: 0, sound: true, ...recall("settings") };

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

const languages = () => ({ language: book.language, helpLanguage: book.language });

/** Show a card, then fill it with the answer. */
async function answerIn(title, question, spoken) {
  const mine = ++asked;
  const card = make("div", "", "card");
  if (title) {
    const heading = make("h2", title);
    heading.lang = book.language;
    card.append(heading);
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
      answer.lang = book.language;
      answer.textContent = found.meaning || found.answer;
      if (found.why) {
        const why = make("p", found.why, "because");
        why.lang = book.language;
        card.append(why);
      }
    }
  } catch (error) {
    if (mine !== asked) return;
    answer.textContent = error.message;
  }
  announce(`${spoken} ${answer.textContent}`);
}

function showTab(name) {
  tab = name;
  asked++;
  for (const button of document.querySelectorAll("[data-tab]")) button.setAttribute("aria-pressed", button.dataset.tab === name);
  if (name === "word") {
    if (chosen) return showMeaning();
    $("panel").replaceChildren(make("p", "Tap a word in the book to see what it means here."));
  } else if (name === "page") {
    const button = make("button", visible().length === 1 ? "Summarise this page" : "Summarise these pages", "line-button");
    button.addEventListener("click", () => {
      const text = sentences.filter((_, position) => onShow(position)).map((sentence) => sentence.text).join(" ");
      if (!text) return $("panel").replaceChildren(make("p", "There is no text here to summarise."));
      answerIn("", () => helper.help({ action: "summarise", text, paragraph: text, ...languages() }), "In short:");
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
  const { text: sentence, paragraph } = sentences[position];
  answerIn(word, () => helper.meaning({ word, sentence, paragraph, ...languages() }), `${word}:`);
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

function showOriginal() {
  if ($("original").hidden || !book) return;
  // The scanned page that the first line on show came from.
  const source = paper ? paper.source() : [...$("story").children]
    .find((block) => leafAt([...block.getClientRects()].at(-1)) >= leaf)?.dataset.source;
  const number = book.pages[source ?? 0].number;
  const url = `/api/books/${book.id}/original?page=${number}`;
  if ($("original-image").getAttribute("src") === url) return;
  $("original-note").textContent = "";
  $("original-image").hidden = false;
  $("original-image").alt = `Original scan of page ${number}`;
  $("original-image").src = url;
}
$("original-image").addEventListener("error", () => {
  $("original-image").hidden = true;
  $("original-note").textContent = "The original could not be shown.";
});
$("original-button").addEventListener("click", () => {
  const open = $("original").hidden;
  $("original").hidden = !open;
  $("original-button").setAttribute("aria-expanded", open);
  $("spread").classList.toggle("beside", open);
  layOut();
});

/* --- Narration --- */

const audio = new Audio();
let state = "idle"; // idle | loading | playing | paused
let ready = { position: -1, url: "", loading: null }; // The next clip, fetched early.

function setState(next) {
  state = next;
  paper?.reading(next === "playing" || next === "loading");
  $("play").textContent = { idle: "Listen", loading: "Loading…", playing: "Pause", paused: "Continue" }[next];
}

function forgetNext() {
  ready.loading?.abort();
  if (ready.url) URL.revokeObjectURL(ready.url);
  ready = { position: -1, url: "", loading: null };
}

function stop() {
  audio.pause();
  audio.removeAttribute("src");
  forgetNext();
  $("audio-message").textContent = "";
  setState("idle");
}

async function prepare(position) {
  if (!sentences[position] || ready.position === position) return;
  forgetNext();
  const mine = ready = { position, url: "", loading: new AbortController() };
  try {
    const blob = await (await fetch(sentences[position].url, { signal: mine.loading.signal })).blob();
    // A failed clip is asked for again, with its message, when its turn comes.
    if (ready === mine && blob.type.startsWith("audio/")) mine.url = URL.createObjectURL(blob);
  } catch { /* As above. */ }
}

let playingUrl = "";

function speak(position) {
  const sentence = sentences[position];
  if (!sentence) return;
  if (book.voice === false) {
    $("audio-message").textContent = "The sample story has no voice yet. Add your own PDF to listen.";
    return;
  }
  $("audio-message").textContent = "";
  current = place = position;
  if (onShow(position)) markCurrent();
  else turnTo(sentence.leaf);
  keepPlace();
  if ($("story").contains(document.activeElement)) sentence.span?.focus({ preventScroll: true });
  if (!paper) sentence.span.scrollIntoView({ block: "nearest", behavior: calm.matches ? "auto" : "smooth" });

  if (playingUrl) URL.revokeObjectURL(playingUrl);
  playingUrl = "";
  if (ready.position === position && ready.url) {
    playingUrl = ready.url;
    ready = { position: -1, url: "", loading: null };
  }
  setState("loading");
  audio.src = playingUrl || sentence.url;
  play();
}

function play() {
  audio.play().catch((error) => {
    // AbortError: another sentence or a pause took over. Load errors arrive below.
    if (error.name === "NotAllowedError") setState("paused");
  });
}

audio.addEventListener("playing", () => {
  setState("playing");
  prepare(current + 1);
});
audio.addEventListener("waiting", () => { if (state === "playing") setState("loading"); });
// A sentence can run on to the next page. Turn when the voice gets there.
audio.addEventListener("timeupdate", () => {
  const parts = paper?.where(current)?.parts;
  if (!parts?.length || state !== "playing" || !audio.duration) return;
  const part = parts.findLast(({ share }) => audio.currentTime / audio.duration >= share);
  if (part && part.leaf > Math.max(...visible())) turnTo(part.leaf);
});
audio.addEventListener("ended", async () => {
  const next = current + 1;
  if (paper && sentences[next] && !onShow(next)) {
    // Let the page land before the voice goes on.
    await turnTo(sentences[next].leaf);
    if (current !== next - 1 || state !== "playing") return;
  }
  if (sentences[next]) return speak(next);
  stop();
  current = -1;
  markCurrent();
  announce("The end.");
});
audio.addEventListener("error", async () => {
  if (!audio.getAttribute("src")) return; // Cleared by stop().
  const position = current;
  const thisVisit = visit;
  setState("idle");
  // An audio element hides the reason, so ask the server for it.
  let message = "This sentence could not be played. Please try again.";
  try {
    await request(sentences[position].url);
  } catch (error) {
    message = error.message;
  }
  if (position === current && thisVisit === visit && state === "idle") $("audio-message").textContent = message;
});

function toggle() {
  if (state === "playing" || state === "loading") {
    audio.pause();
    setState("paused");
  } else if (state === "paused") {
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
