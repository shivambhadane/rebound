// The library: every book in this browser, how far the reader has got, and everything they have kept.
import * as library from "./library.js";
import { PENS } from "./menu.js";
import { add, coverOf, readyBook, readyBooks, request, tidyName } from "./shelf.js";

const $ = (id) => document.getElementById(id);
const LETTERS_A_MINUTE = 1000; // About 170 words, an easy reading pace.
const VIEWS = { all: "All", reading: "Reading", new: "Not started", done: "Finished", notes: "My notes" };
const LANGUAGES = {
  "en-IN": "English", "hi-IN": "Hindi", "mr-IN": "Marathi", "bn-IN": "Bengali", "gu-IN": "Gujarati", "kn-IN": "Kannada",
  "ml-IN": "Malayalam", "od-IN": "Odia", "pa-IN": "Punjabi", "ta-IN": "Tamil", "te-IN": "Telugu",
};
let view = "all";

function make(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

const count = (number, one, many = `${one}s`) => `${number}\u00a0${number === 1 ? one : many}`;

function timeLeft(letters) {
  const minutes = letters / LETTERS_A_MINUTE;
  if (minutes < 1.5) return "about a minute left";
  if (minutes < 55) return `about ${Math.round(minutes)} minutes left`;
  const hours = Math.round(minutes / 30) / 2;
  return `about ${hours === 1 ? "an hour" : `${hours} hours`} left`;
}

const stateOf = (kept) => (kept.done ? "done" : kept.share > 0 ? "reading" : "new");

/** How far along a book is, in words. kept: { share, left, done }. */
export function describe(kept) {
  if (kept.done) return "Finished";
  const left = kept.left ? timeLeft(kept.left) : "";
  if (!(kept.share > 0)) return ["Not started", left.replace(" left", " to read")].filter(Boolean).join(" · ");
  // Never 100% before it is finished, and never 0% once it is begun.
  return `${Math.min(99, Math.max(1, Math.floor(kept.share * 100)))}% read · ${left}`;
}

/** The line a key such as "12.3" points at: the fourth sentence on page 12 of the file. */
function lineAt(book, key) {
  const [number, index] = String(key).split(".").map(Number);
  return book.pages.find((page) => page.number === number)?.paragraphs?.flatMap(({ sentences }) => sentences)[index] || "";
}

/** What the reader has kept in a book: { key, kind, name, colour?, text?, word? }. */
function thingsIn(kept) {
  return [
    ...Object.entries(kept.notes || {}).map(([key, text]) => ({ key, kind: "note", name: "Note", text })),
    ...(kept.bookmarks || []).map((key) => ({ key, kind: "bookmark", name: "Bookmark", ribbon: kept.ribbons?.[key] || "red" })),
    ...(kept.marks || []).filter((key) => typeof key === "string").map((key) => {
      const pen = PENS[kept.colours?.[key]] || PENS.yellow;
      return { key, kind: "highlight", name: `Highlight ${pen.sign} ${pen.means}`, colour: kept.colours?.[key] || "yellow", parts: kept.spans?.[key] };
    }),
    ...(kept.words || []).map(({ key, word, meaning, language }) => ({ key, kind: "word", name: "Word", word, text: meaning, language })),
  ];
}

/** Letters in a book that has never been opened, so its length can be shown. */
const lettersIn = (book) => book.pages.reduce((sum, page) => sum
  + (page.paragraphs || []).reduce((all, { sentences }) => all + sentences.join(" ").length, 0), 0);

const ownNames = () => request("/api/own-books").then((response) => response.json()).catch(() => []);

/** Free books fill an empty library. Where the owner's own books do that, only the free ones already begun are shown. */
function isShown({ id }, withOwn) {
  const kept = library.recall(id) || {};
  return !kept.hidden && (!withOwn || kept.shown || kept.share > 0 || kept.done || thingsIn(kept).length > 0);
}

async function everyBook() {
  const [own, free, names] = await Promise.all([library.all(), readyBooks().catch(() => []), ownNames()]);
  // Names that came from a file, saved before they were tidied.
  for (const book of own) {
    const name = book.titled ? book.title : tidyName(book.title);
    if (name !== book.title) await library.save(Object.assign(book, { title: name }));
  }
  const ready = free.filter((book) => isShown(book, names.length > 0));
  // The last one read comes first. Books that come with Rebound follow the reader's own until they are opened.
  const books = [...own, ...ready.map((book) => ({ ...book, ready: true }))]
    .map((book) => ({ book, kept: library.recall(book.id) || {} }))
    .sort((a, b) => (b.kept.opened || b.book.opened || 0) - (a.kept.opened || a.book.opened || 0));
  return books.map(({ book, kept }) => {
    if (!kept.left && !kept.done) kept.left = book.letters ?? lettersIn(book);
    if (book.ready) return { book, kept, state: stateOf(kept) };
    // Places saved before the library existed have no share yet.
    if (kept.share === undefined && kept.place && kept.place !== book.pages.find((page) => page.paragraphs?.length)?.number + ".0") {
      kept.share = Math.min(0.99, Math.max(0.01, (parseInt(kept.place, 10) - 1) / book.pages.length));
      kept.left = Math.round(kept.left * (1 - kept.share));
    }
    return { book, kept, state: stateOf(kept) };
  });
}

const pictures = new Map(); // Cover pictures already on screen, by book.

function coverFor(book) {
  const cover = make("a", "", "cover");
  cover.href = `#${book.id}`;
  // The title beside it is the same link.
  cover.tabIndex = -1;
  cover.ariaHidden = "true";
  const shade = [...book.id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 997, 7) % 5;
  cover.dataset.cloth = shade;
  const name = make("span", book.title);
  name.lang = book.language;
  cover.append(name);
  if (!book.ready) showPicture(book, cover);
  return cover;
}

let drawing = Promise.resolve(); // One at a time: opening a large PDF takes a moment.
function showPicture(book, cover) {
  const put = (url) => {
    const image = make("img");
    image.alt = "";
    image.src = url;
    cover.replaceChildren(image);
  };
  if (pictures.has(book.id)) return put(pictures.get(book.id));
  drawing = drawing.then(async () => {
    if (!cover.isConnected) return;
    const blob = await coverOf(book);
    if (!blob) return;
    if (!pictures.has(book.id)) pictures.set(book.id, URL.createObjectURL(blob));
    put(pictures.get(book.id));
  }).catch(() => {});
}

function action(name, book, run) {
  const button = make("button", name, "line-button");
  button.ariaLabel = `${name}: ${book.title}`;
  button.addEventListener("click", run);
  return button;
}

/** Draw the library again, and put the keyboard back where it was. */
async function again(id, message) {
  await fill();
  $("announce").textContent = message;
  ([...$("volumes").querySelectorAll("h3 a")].find((link) => link.hash === `#${id}`) || $("library-title")).focus();
}

/** Take a book back to its cover. The reader says what happens to their notes. Words and sound already paid for stay. */
function reset(book, kept) {
  const box = $("reset");
  const things = thingsIn(kept).length;
  $("reset-title").textContent = `Reset “${book.title}”?`;
  $("reset-text").textContent = "The book goes back to its cover, as if you had not started it." + (things
    ? " You can keep your notes, bookmarks, highlights and words, or erase them. Erased notes cannot be brought back." : "");
  $("reset-keep").textContent = things ? "Start again, keep my notes" : "Start again";
  $("reset-all").hidden = !things;
  box.returnValue = "";
  box.onclick = ({ target }) => { if (target.matches("button")) box.close(target.value); };
  box.onclose = () => {
    const choice = box.returnValue;
    if (!choice) return; // Cancelled: the browser puts the keyboard back on Reset.
    const { notes, bookmarks, ribbons, marks, colours, spans, words } = library.recall(book.id) || {};
    // shown: a free book stays in the library even though it is no longer begun.
    library.remember(book.id, { shown: true, ...(choice === "keep" && { notes, bookmarks, ribbons, marks, colours, spans, words }) });
    again(book.id, !things ? "Book reset." : choice === "keep" ? "Book reset. Your notes are kept." : "Book reset. Your notes are erased.");
  };
  box.showModal();
}

function volume({ book, kept, state }) {
  const item = make("li", "", "volume");
  const body = make("div");
  const title = make("h3");
  const link = make("a", book.title);
  link.href = `#${book.id}`;
  link.lang = book.language;
  title.append(link);
  body.append(title, make("p", describe(kept), "note"));
  if (state !== "new") {
    const bar = make("progress");
    bar.max = 1;
    bar.value = kept.done ? 1 : kept.share;
    bar.ariaHidden = "true"; // The words above say the same.
    body.append(bar);
  }
  const all = thingsIn(kept);
  const things = ["note", "bookmark", "highlight", "word"].map((name) => [all.filter(({ kind }) => kind === name).length, name])
    .filter(([number]) => number).map(([number, name]) => count(number, name));
  const about = book.ready ? `${LANGUAGES[book.language]} · Free book` : count(book.pages.length, "PDF page");
  if (book.author) {
    const author = make("p", book.author);
    author.lang = book.language;
    title.after(author);
  }
  body.append(make("p", [about, ...things].join(" · "), "note"));

  const more = make("details");
  const summary = make("summary", "More");
  summary.ariaLabel = `More for ${book.title}`;
  more.append(summary, action(kept.done ? "Mark as not finished" : "Mark as finished", book, () => {
    library.remember(book.id, { ...library.recall(book.id), done: !kept.done });
    again(book.id, kept.done ? "Marked as not finished" : "Marked as finished");
  }), action("Reset", book, () => reset(book, kept)));
  if (!book.ready) {
    more.append(action("Rename", book, async () => {
      const name = prompt("Name of this book", book.title)?.trim().slice(0, 120);
      if (!name) return;
      await library.save({ ...book, title: name, titled: true });
      again(book.id, "Renamed");
    }), action("Remove", book, async () => {
      if (!confirm(`Remove “${book.title}” from this browser? Its notes, bookmarks and highlights go too. The file on your device stays.`)) return;
      await library.remove(book.id);
      const own = Object.entries(ownIds()).find(([, id]) => id === book.id);
      if (own) library.remember("own-books", { ...ownIds(), [own[0]]: "removed" });
      again("", "Book removed");
    }));
  } else {
    more.append(action("Remove", book, () => {
      if (!confirm(`Remove “${book.title}” from this library? Its notes, bookmarks and highlights go too.`)) return;
      library.remember(book.id, { hidden: true });
      again("", "Book removed");
    }));
  }
  body.append(more);
  item.append(coverFor(book), body);
  return item;
}

/** Everything kept in one book, in reading order. Each one opens its place. */
async function keptIn({ book, kept }) {
  const all = thingsIn(kept);
  if (!all.length) return [];
  if (book.ready) book = await readyBook(book.id);
  const order = (key) => key.split(".").reduce((sum, part) => sum * 100000 + Number(part), 0);
  const section = make("section");
  const title = make("h2", book.title);
  title.lang = book.language;
  const list = make("ul");
  list.append(...all.sort((a, b) => order(a.key) - order(b.key)).map(({ key, name, text, word, language, colour, parts, ribbon }) => {
    const item = make("li");
    const link = make("a", "", "card");
    link.href = `#${book.id}@${key}`;
    if (colour || ribbon) link.dataset.colour = colour || ribbon;
    if (ribbon) link.dataset.kind = "ribbon";
    link.append(make("span", `${name} · ${book.ready ? "Part" : "PDF page"} ${parseInt(key, 10)}`, "note"));
    const quote = make("span", word || (parts ? parts.map(([from, to]) => lineAt(book, key).slice(from, to).trim()).join(" … ") : lineAt(book, key)), "quote");
    quote.lang = book.language;
    link.append(quote);
    if (text) {
      const own = make("span", text, "written");
      if (language) own.lang = language;
      link.append(own);
    }
    item.append(link);
    return item;
  }));
  section.append(title, list);
  return [section];
}

/** The rest of the last row, so the shelf always reaches the edge. */
const addTile = make("li", "", "add-tile");
addTile.append(make("a", "Add another book"));
addTile.firstChild.href = "#add";
new ResizeObserver(() => {
  if (!addTile.isConnected) return;
  addTile.style.gridColumn = "auto"; // Its own width must not count.
  const across = getComputedStyle($("volumes")).gridTemplateColumns.split(" ").length;
  addTile.style.gridColumn = `span ${across - (($("volumes").children.length - 1) % across)}`;
}).observe($("volumes"));

async function fill() {
  const books = await everyBook();
  const has = (state) => books.filter((each) => each.state === state).length;
  const notes = books.reduce((sum, { kept }) => sum + thingsIn(kept).length, 0);
  const numbers = { all: books.length, reading: has("reading"), new: has("new"), done: has("done"), notes };

  $("views").replaceChildren(...Object.entries(VIEWS).map(([name, words]) => {
    const button = make("button", words);
    button.append(make("span", String(numbers[name])));
    button.setAttribute("aria-pressed", name === view);
    button.addEventListener("click", async () => {
      view = name;
      await fill();
      $("views").querySelector("[aria-pressed=true]").focus();
    });
    return button;
  }));

  const begun = numbers.reading + numbers.done;
  $("library-sum").textContent = `${count(books.length, "book")}. ${begun ? `You have started ${begun}${numbers.done ? ` and finished ${numbers.done}` : ""}.` : "Pick one and turn the first page."}`;

  // The book to go on with, or one to begin.
  const next = books.find(({ state }) => state === "reading") || books.find(({ state }) => state === "new");
  $("go-on").hidden = !next;
  if (next) {
    const reading = next.state === "reading";
    $("go-on-name").textContent = reading ? "Go on reading" : "Start with this one";
    $("go-on-link").textContent = reading ? "Continue" : "Open";
    $("go-on-title").textContent = next.book.title;
    $("go-on-title").lang = next.book.language;
    $("go-on-text").textContent = describe(next.kept);
    $("go-on-link").href = `#${next.book.id}`;
    $("go-on-cover").replaceChildren(coverFor(next.book));
  }

  const empty = {
    reading: "Nothing is open yet. Start any book and it moves here.",
    new: "You have started every book here.",
    done: "Books you finish will stand here.",
    notes: "Notes, bookmarks, highlights and saved words from all your books will be here.",
  }[view];
  const kept = view === "notes" ? (await Promise.all(books.map(keptIn))).flat() : [];
  const shown = books.filter(({ state }) => view === "all" || state === view);
  $("volumes").hidden = view === "notes" || !shown.length;
  $("volumes").replaceChildren(...(view === "notes" ? [] : [...shown.map(volume), addTile]));
  $("all-notes").replaceChildren(...kept);
  $("library-empty").textContent = (view === "notes" ? kept : shown).length ? "" : empty;
}

let filling;

/** On the owner's computer, put the PDFs in the project's book folder into the library. Books they removed stay away. */
export function addOwnBooks() {
  return (filling ??= addMissing().finally(() => { filling = undefined; }));
}

async function addMissing() {
  const names = await ownNames();
  if (!names.length) return;
  const ids = ownIds(); // The id of each file that was added, or "removed".
  const here = new Set((await library.all()).map(({ id }) => id));
  const missing = names.map((name, number) => ({ name, number })).filter(({ name }) => ids[name] !== "removed" && !here.has(ids[name]));
  const failed = [];
  for (const [index, { name, number }] of missing.entries()) {
    $("filling").textContent = `Adding your books: ${index + 1} of ${missing.length}…`;
    try {
      const data = await (await request(`/api/own-books/${number}`)).blob();
      const id = await add(new File([data], name, { type: "application/pdf" }), "en-IN", () => {});
      library.remember("own-books", { ...ownIds(), [name]: id });
    } catch (error) {
      failed.push(`${name}: ${error.message}`);
    }
    // Do not pull the list away from under the keyboard.
    if (!$("library").hidden && !$("volumes").contains(document.activeElement)) await fill();
  }
  $("filling").textContent = failed.length ? `Not added: ${failed.join(" ")}` : "";
}

function ownIds() {
  const kept = library.recall("own-books");
  return kept && !Array.isArray(kept) ? kept : {};
}

export async function showLibrary() {
  await fill();
  addOwnBooks();
}
