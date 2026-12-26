// Turn a file into a book: read its text, have scans read a few at a time, and lay it out as sentences.
import * as library from "./library.js";
import { lettersOfScan } from "./scan.js";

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
    if (response.status === 401 && url !== "/api/session") dispatchEvent(new CustomEvent("rebound-sign-in", { detail: url }));
    throw Object.assign(new Error(problem.message || "Something went wrong. Please try again."), { status: response.status });
  }
  return response;
}
export const send = (url, body) =>
  request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

let ready; // The books that come with Rebound: { id, title, author, language, pages, letters, file }.
export const readyBooks = () => (ready ??= request("books/index.json").then((response) => response.json()).catch((error) => {
  ready = undefined;
  throw error;
}));

/** One of those books, whole, or undefined if this is not one. */
export async function readyBook(id) {
  const found = (await readyBooks()).find((each) => each.id === id);
  return found && { ...(await (await request(found.file)).json()), ready: true };
}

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

// Many PDFs carry the name of the program or file that made them.
const isTitle = (inside) => inside.length > 2 && !/\.\w{2,5}$|^\w+:\S|^(untitled|microsoft|slide|document\d*$)/i.test(inside);

/** A readable name from a file name: "my first book{A Writer}(2015){932}" is "My First Book". */
export function tidyName(name) {
  const words = name
    .replace(/\{[^}]*\}|\([^)]*\b(1[5-9]|20)\d\d\b[^)]*\)|^\s*\[[^\]]*\]/g, " ") // Codes, (year, publisher) and [series].
    .replace(/[-–\s]*\b(libgen|z-?lib(rary)?|annas?-archive)\b\S*/gi, " ")
    .replace(/_ /g, ": ").replace(/[_\s]+/g, " ")
    .replace(/^[\s\-–:]+|[\s\-–:]+$/g, "");
  if (!/\p{L}/u.test(words)) return name.trim().slice(0, 120) || "Untitled";
  const small = /^(a|an|and|as|at|but|by|for|from|in|of|on|or|the|to|with)$/;
  const nice = words !== words.toLowerCase() ? words
    : words.split(" ").map((word, at) => (at && small.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1))).join(" ");
  return nice.slice(0, 120);
}

const COVER_WIDTH = 420;

/** The part of a picture inside any plain edge, so a cover printed on a larger page fills its place. */
function inside(image) {
  const side = 200;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const brush = canvas.getContext("2d", { willReadFrequently: true });
  brush.drawImage(image, 0, 0, side, side);
  const { data } = brush.getImageData(0, 0, side, side);
  const plain = (x, y) => [0, 1, 2].every((part) => Math.abs(data[(y * side + x) * 4 + part] - data[part]) < 14);
  const line = (at, across) => Array.from({ length: side }, (_, other) => other).every((other) => (across ? plain(other, at) : plain(at, other)));
  const edge = (across, from, step) => {
    let at = from;
    while (at >= 0 && at < side && line(at, across)) at += step;
    return at;
  };
  const [left, top, right, bottom] = [edge(false, 0, 1), edge(true, 0, 1), edge(false, side - 1, -1) + 1, edge(true, side - 1, -1) + 1];
  // Only a picture with straight sides, on a larger empty page. A cover may have a plain edge of its own.
  const filled = (at, across) => {
    const [from, to] = across ? [left, right] : [top, bottom];
    let count = 0;
    for (let other = from; other < to; other++) count += across ? !plain(other, at) : !plain(at, other);
    return count > (to - from) * 0.8;
  };
  const onPage = left > 0 && top > 0 && right < side && bottom < side && right - left > side * 0.6 && bottom - top > side * 0.6
    && filled(left + 1, false) && filled(right - 2, false) && filled(top + 1, true) && filled(bottom - 2, true);
  if (!onPage) return [0, 0, image.width, image.height];
  const [across, down] = [image.width / side, image.height / side];
  return [left * across, top * down, (right - left) * across, (bottom - top) * down];
}

/** Keep a small picture of page 1. */
async function makeCover(id, source) {
  const image = await createImageBitmap(await source.picture(1));
  const [x, y, width, height] = inside(image);
  const canvas = document.createElement("canvas");
  canvas.width = COVER_WIDTH;
  canvas.height = Math.round(COVER_WIDTH * height / width);
  canvas.getContext("2d").drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
  image.close();
  const picture = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  await library.saveCover(id, picture);
  return picture;
}

/** The picture on the front of a book, if its first page is one. Books added before the library had covers get theirs here. */
export async function coverOf(book) {
  const known = await library.cover(book.id);
  if (known || book.pages[0].state !== "picture") return known;
  const source = await fileOf(book.id);
  return source && makeCover(book.id, source);
}

/** The file's own pages for the real book, or undefined if the browser no longer has the file. */
export async function pagesOf(book) {
  const source = await fileOf(book.id);
  if (!source) return undefined;
  let front = null;
  if ((book.pages[0].state === "picture" || book.pages[0].picture) && source.pageCount > 2) {
    // The first page is a picture, so it goes on the front of the book.
    const image = await createImageBitmap(await source.picture(1));
    front = await createImageBitmap(image, ...inside(image).map(Math.round));
    image.close();
  }
  // In a printed book odd numbers are on the right. Without numbers, the first page inside is on the right.
  const oddRight = await numbering(source);
  const shift = front ? (oddRight === 0 ? 2 : 1) : (oddRight === 1 ? 1 : 0);
  /** A page read as a scan has its words in the picture, so they are looked for there. */
  const letters = async (number, width, height) => {
    const { paragraphs } = book.pages[number - 1];
    if (!paragraphs?.some(({ box }) => box)) return source.letters(number, width, height);
    return lettersOfScan(paragraphs, await source.sheet(number, width, Math.round(height)), await source.frame(number, width, height));
  };
  return {
    count: source.pageCount, shape: await source.shape(), front, shift, sheet: source.sheet, letters,
    chapters: await source.chapters().catch(() => []),
  };
}

/** Are odd printed numbers on pages at even (0) or odd (1) places in the file, counted from 0? Undefined if it is not clear. */
async function numbering(source) {
  const votes = [0, 0];
  const step = Math.max(1, Math.floor(source.pageCount / 12));
  for (let number = 1 + step; number <= source.pageCount; number += step) {
    const runs = (await source.letters(number, 1000, 1400).catch(() => [])).filter(({ text }) => text.trim());
    const printed = [runs[0], runs.at(-1)].map((run) => run?.text.trim()).find((text) => /^\d{1,4}$/.test(text));
    if (printed) votes[(number - 1 + Number(printed) + 1) % 2]++;
  }
  const [even, odd] = votes;
  return Math.max(even, odd) >= 3 && Math.max(even, odd) >= 3 * Math.min(even, odd) ? Number(odd > even) : undefined;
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

  // The title stored in the file is safest: the first large words are often an author or "Contents".
  const title = (isTitle(source.title) ? source.title.slice(0, 120) : "") || headingOf(pages);
  const book = { id, title: title || tidyName(file.name.replace(/\.\w+$/, "")), titled: Boolean(title), language, opened: Date.now(), pages };
  // loose: the browser would not keep it, so it lasts only until the page is closed.
  book.loose = !(await library.saveFile(id, file));
  if (!(await library.save(book))) book.loose = true;
  navigator.storage?.persist?.().catch(() => {});
  if (raw[0].kind !== "text" && pages[0].state !== "blank") await makeCover(id, source).catch(() => {});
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
    throw new Error("Reading this page is taking too long. Please try again later.");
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
  const note = (source, text, unread = false, last = source) => {
    blocks.push({ kind: "empty", source, last, note: text, unread, first: sentences.length, count: 0 });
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
        : `Page ${number} is a scan. It is read as you reach it.`, true, source);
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
        const broken = /\p{Ll}-$/u.test(last.text) && /^\p{Ll}/u.test(text);
        const start = broken ? last.text.slice(0, -1) : `${last.text} `;
        (last.pieces ??= [{ source: last.source, from: 0 }]).push({ source, from: start.length }); // Which page holds what.
        last.text = start + text;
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
