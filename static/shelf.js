// Turn a file into a book: read its text, have scans read a few at a time, and lay it out as sentences.
import * as library from "./library.js";

const BATCH = 20; // Pages cleaned in one request.
const BESIDE = 2; // Neighbours sent with them, so repeated headers are recognised.
const SCANS = 3; // Pages read by Sarvam in one go.
const SCAN_BYTES = 3.9 * 1024 * 1024;
const LONGEST = 500; // Letters in one spoken sentence.

/** Fetch, or throw an Error whose message is written for the reader. */
export async function request(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error("Rebound could not be reached. Check your connection and try again.");
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw Object.assign(new Error(problem.message || "Something went wrong. Please try again."), { status: response.status });
  }
  return response;
}
export const send = (url, body) =>
  request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const files = new Map(); // The open file of each book.

/** The book's own file, for its scans and original pages. Undefined if the browser no longer has it. */
export async function fileOf(id) {
  if (!files.has(id)) {
    const file = await library.file(id);
    if (!file) return undefined;
    files.clear(); // One large file in memory is enough.
    files.set(id, import("./pdf.js").then(({ openBook }) => openBook(file)));
  }
  return files.get(id);
}

/* --- Adding --- */

function headingOf(pages) {
  for (const page of pages.slice(0, 5)) {
    const title = page.paragraphs.find((paragraph) => paragraph.kind === "title");
    if (title) return title.sentences.join(" ").slice(0, 120);
  }
  return "";
}

function nameOf(inside, name) {
  // Many PDFs carry the name of the program or file that made them.
  const real = inside.length > 2 && !/\.\w{2,5}$|^\w+:\S|^(untitled|microsoft|slide|document\d*$)/i.test(inside);
  return (real ? inside : name.replace(/\.\w+$/, "").replace(/[_]+/g, " ").trim()).slice(0, 120) || "Untitled";
}

/** Read the text of a new book. Free: scans are left for later. Returns its id. */
export async function add(file, language, report) {
  const { openBook } = await import("./pdf.js");
  const source = await openBook(file);
  const id = await library.idFor(file, language);
  if (await library.get(id)) {
    if (!(await library.file(id))) await library.saveFile(id, file);
    return id;
  }

  const raw = [];
  let other = "";
  let mistaken = 0;
  for (let number = 1; number <= source.pageCount; number++) {
    // One damaged page must not stop the book.
    const page = await source.page(number, language).catch(() => ({ kind: "scan" }));
    raw.push({ number, ...page });
    if (page.other) {
      other = page.other;
      mistaken++;
    }
    if (number % 10 === 0) report(number, source.pageCount);
  }
  if (mistaken > source.pageCount / 2) {
    throw new Error(`This book looks like it is in ${other}. Choose that language, then open it again.`);
  }

  const pages = raw.map(({ number, kind }) => ({ number, state: kind === "text" ? "read" : "scan", paragraphs: [] }));
  await clean(raw, pages);
  if (raw.filter((page) => page.kind === "text").length >= raw.length / 2) {
    // In a book with real text, a page without any is a picture or an empty side, so it is not paid for.
    for (const page of raw) {
      if (page.empty) pages[page.number - 1].state = (await source.isBlank(page.number).catch(() => false)) ? "blank" : "picture";
    }
  }

  const heading = headingOf(pages);
  const book = { id, title: heading || nameOf(source.title, file.name), titled: Boolean(heading), language, opened: Date.now(), pages };
  // loose: the browser would not keep it, so it lasts only until the page is closed.
  book.loose = !(await library.saveFile(id, file));
  if (!(await library.save(book))) book.loose = true;
  navigator.storage?.persist?.().catch(() => {});
  files.clear();
  files.set(id, Promise.resolve(source));
  return id;
}

async function clean(raw, pages) {
  const batches = [];
  for (let from = 0; from < raw.length; from += BATCH) batches.push(from);
  const work = async () => {
    for (let from = batches.shift(); from !== undefined; from = batches.shift()) {
      const sent = raw.slice(Math.max(0, from - BESIDE), from + BATCH + BESIDE).filter((page) => page.kind === "text");
      if (!sent.length) continue;
      const answer = await (await send("/api/text", { pages: sent.map(({ number, blocks }) => ({ number, blocks })) })).json();
      for (const { number, paragraphs } of answer.pages) {
        if (number > from && number <= from + BATCH) pages[number - 1].paragraphs = paragraphs;
      }
    }
  };
  await Promise.all([work(), work(), work(), work()]);
}

/* --- Scanned pages --- */

const rest = (ms) => new Promise((done) => setTimeout(done, ms));

/** The scanned pages to read next: any on show or up to two pages ahead. */
export function wanted(book, from, to) {
  const first = book.pages.findIndex((page, index) => index >= from && index <= to + 2 && page.state === "scan");
  if (first < 0) return [];
  const chosen = [];
  for (let index = first; chosen.length < SCANS && book.pages[index]?.state === "scan"; index++) chosen.push(index);
  return chosen;
}

/** Have pages read by Sarvam (about ₹0.50 each) and saved. Throws when none could be sent. */
export async function readScans(book, indexes) {
  // A scan that was already paid for, but not collected before the page closed.
  const job = book.job || (await sendScans(book, indexes));
  if (!job) return;
  let answer;
  for (let tries = 0, misses = 0; tries < 150; tries++) {
    try {
      answer = await (await request(`/api/pages/${job.id}`)).json();
      misses = 0;
    } catch (error) {
      if (++misses > 4) throw error;
    }
    if (answer && answer.status !== "working") break;
    await rest(tries < 3 ? 1000 : 2000);
  }
  delete book.job;
  if (!answer || answer.status === "working") {
    for (const index of job.indexes) book.pages[index].state = "failed";
    await library.save(book);
    throw new Error("Reading this page is taking too long. Press Original to see it, or try again later.");
  }
  job.indexes.forEach((index, at) => {
    const found = answer.pages?.find((page) => page.number === at + 1);
    Object.assign(book.pages[index], found ? { state: "read", paragraphs: found.paragraphs } : { state: "failed" });
  });
  const heading = book.titled ? "" : headingOf(book.pages);
  if (heading) Object.assign(book, { title: heading, titled: true });
  await library.save(book);
}

async function sendScans(book, indexes) {
  const file = await fileOf(book.id);
  if (!file) throw new Error("This browser no longer has the book’s file. Add the file again to read its other pages.");
  const form = new FormData();
  form.append("language", book.language);
  const sent = [];
  let size = 0;
  for (const index of indexes) {
    const page = book.pages[index];
    let picture;
    try {
      if (!page.forced && (await file.isBlank(page.number))) {
        page.state = "blank";
        continue;
      }
      picture = await file.picture(page.number);
    } catch {
      page.state = "failed";
      continue;
    }
    if (sent.length && size + picture.size > SCAN_BYTES) break;
    size += picture.size;
    form.append("page", picture, `${page.number}.jpg`);
    sent.push(index);
  }
  if (sent.length) {
    const { job_id: id } = await (await request("/api/pages", { method: "POST", body: form })).json();
    book.job = { id, indexes: sent };
  }
  await library.save(book);
  return book.job;
}

/* --- Pages into sentences --- */

const ENDED = /[।॥.?!…:;]["'”’»)\]]*$/;

/** Does this sentence carry on at the top of the next page? inside: it follows others in its paragraph. */
function carriesOn(before, after, inside) {
  if (ENDED.test(before) || before.length + after.length > LONGEST) return false;
  const first = after.match(/\p{L}/u)?.[0] || "";
  return first === first.toLowerCase() || before.length > 60 || inside;
}

/**
 * The book as one list of sentences, and the blocks that hold them.
 * A sentence's key is its page and its number there, so places and highlights stay right as scans arrive.
 */
export function compose(book) {
  const sentences = [];
  const blocks = [];
  let joinable = false; // Is the block before this page a paragraph with nothing missing in between?
  const note = (source, text, unread = false) => {
    blocks.push({ kind: "empty", source, note: text, unread, first: sentences.length, count: 0 });
    joinable = false;
  };
  for (let source = 0; source < book.pages.length; source++) {
    const { number, state = "read", paragraphs } = book.pages[source];
    if (state === "blank") continue;
    if (state === "scan") {
      const from = source;
      while (book.pages[source + 1]?.state === "scan") source++;
      note(from, source > from
        ? `Pages ${number} to ${book.pages[source].number} are scans. They are read as you reach them.`
        : `Page ${number} is a scan. It is read as you reach it.`, true);
      continue;
    }
    if (state === "picture") { note(source, `There is a picture on page ${number}. Press Original to see it.`); continue; }
    if (state === "failed") { note(source, `Page ${number} could not be read. Press Original to see it.`); continue; }
    if (!paragraphs.length) { note(source, `No text was found on page ${number}. Press Original to check it.`); continue; }

    let index = 0;
    for (const paragraph of paragraphs) {
      const list = paragraph.sentences.map((text) => ({ text, key: `${number}.${index++}`, source }));
      const last = sentences.at(-1);
      if (joinable && paragraph.kind !== "title" && carriesOn(last.text, list[0].text, blocks.at(-1).count > 1)) {
        const { text, key } = list.shift();
        last.text = /\p{Ll}-$/u.test(last.text) && /^\p{Ll}/u.test(text) ? last.text.slice(0, -1) + text : `${last.text} ${text}`;
        last.also = key;
        blocks.at(-1).count += list.length;
        for (const sentence of list) sentences.push({ ...sentence, block: blocks.length - 1 });
      } else {
        blocks.push({ kind: paragraph.kind === "title" ? "title" : "paragraph", source, first: sentences.length, count: list.length });
        for (const sentence of list) sentences.push({ ...sentence, block: blocks.length - 1 });
      }
      joinable = false; // Only the first paragraph of a page can carry on from the page before.
    }
    joinable = blocks.at(-1).kind === "paragraph";
  }
  for (const { first, count } of blocks) {
    const paragraph = sentences.slice(first, first + count).map(({ text }) => text).join(" ");
    for (let i = first; i < first + count; i++) sentences[i].paragraph = paragraph;
  }
  return { sentences, blocks };
}
