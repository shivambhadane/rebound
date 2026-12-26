// Books, their files and their narration, kept in this browser. The server keeps nothing.

const VOICE = 1; // Raise this when the voices or the speech model change, so old clips are not reused.
const STORES = ["books", "files", "clips"];
const memory = Object.fromEntries(STORES.map((name) => [name, new Map()])); // For browsers that refuse storage.

let opening;
function database() {
  opening ??= new Promise((done, fail) => {
    const open = indexedDB.open("rebound-library", 1);
    open.onupgradeneeded = () => STORES.forEach((name) => open.result.createObjectStore(name));
    open.onsuccess = () => done(open.result);
    open.onerror = () => fail(open.error);
  });
  return opening;
}

async function run(name, mode, ask) {
  const database_ = await database();
  return new Promise((done, fail) => {
    const work = database_.transaction(name, mode);
    const request = ask(work.objectStore(name));
    // A write is safe only when its transaction ends: a full disk can fail it late.
    work.oncomplete = () => done(request.result);
    work.onabort = work.onerror = () => fail(work.error || request.error);
  });
}

async function read(name, key) {
  if (memory[name].has(key)) return memory[name].get(key);
  try {
    return await run(name, "readonly", (store) => store.get(key));
  } catch {
    return undefined;
  }
}

/** Returns false when the browser would not keep it. It still lasts until the page is closed. */
async function write(name, key, value) {
  try {
    await run(name, "readwrite", (store) => store.put(value, key));
    memory[name].delete(key);
    return true;
  } catch {
    memory[name].set(key, value);
    return false;
  }
}

async function erase(name, key) {
  memory[name].delete(key);
  await run(name, "readwrite", (store) => store.delete(key)).catch(() => {});
}

/**
 * A book: { id, title, language, opened, pages: [{ number, state, paragraphs }] }.
 * state is "read", "scan" (waiting to be read by Sarvam), "picture", "blank" or "failed".
 */
export const save = (book) => write("books", book.id, book);
export const get = (id) => read("books", id);
export const saveFile = (id, file) => write("files", id, file);
export const file = (id) => read("files", id);

/** Every book, the last one opened first. */
export async function all() {
  const kept = await run("books", "readonly", (store) => store.getAll()).catch(() => []);
  const books = new Map([...kept, ...memory.books.values()].map((book) => [book.id, book]));
  return [...books.values()].sort((a, b) => b.opened - a.opened);
}

/** Narration stays: another book may share a sentence, and clips are small. */
export async function remove(id) {
  await Promise.all([erase("books", id), erase("files", id), erase("clips", coverKey(id))]);
  try { localStorage.removeItem(`rebound:${id}`); } catch { /* As below. */ }
}

/** A small picture of the front of a book. It lives beside the clips, so older libraries need no change. */
const coverKey = (id) => `cover 3 ${id}`; // 3: empty edges are cut off.
export const saveCover = (id, picture) => write("clips", coverKey(id), picture);
export const cover = (id) => read("clips", coverKey(id));

/**
 * Small things to remember: the settings, and for each book { place, marks, bookmarks, notes, share, left, done }.
 * Private windows may refuse; reading still works.
 */
export function remember(key, value) {
  try { localStorage.setItem(`rebound:${key}`, JSON.stringify(value)); return true; } catch { return false; }
}
export function recall(key) {
  try { return JSON.parse(localStorage.getItem(`rebound:${key}`)); } catch { return null; }
}

/** The same file in the same language is the same book, so its place and scanned pages are found again. */
export async function idFor(file, language) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // crypto.subtle is missing on plain http, as when a phone tries a laptop's server.
  let a = 0xdeadbeef ^ bytes.length;
  let b = 0x41c6ce57 ^ bytes.length;
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 2654435761);
    b = Math.imul(b ^ byte, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  const hex = (number) => (number >>> 0).toString(16).padStart(8, "0");
  return `book-${hex(a)}${hex(b)}-${language.slice(0, 2)}`;
}

const waiting = new Map(); // Two requests for the same sentence make one paid call.

/** The narration of one sentence. Paid for once, then replayed from this browser. */
export async function clip(text, language, fetchClip) {
  const key = JSON.stringify([VOICE, language, text]);
  const known = await read("clips", key);
  if (known) return known;
  if (!waiting.has(key)) {
    waiting.set(key, (async () => {
      const made = await fetchClip();
      await write("clips", key, made);
      return made;
    })().finally(() => waiting.delete(key)));
  }
  return waiting.get(key);
}
