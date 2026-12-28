// Ask for help with a word, sentence or paragraph. Every answer is saved on
// the device, so asking again is instant and free.

const VERSION = 4; // Raise this when answers change shape or prompts improve.

let opening;
function store() {
  opening ??= new Promise((done, fail) => {
    const open = indexedDB.open("rebound-help", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("answers");
    open.onsuccess = () => done(open.result);
    open.onerror = () => fail(open.error);
  });
  return opening;
}

/** Run one database request. Private windows may refuse storage; help still works. */
async function saved(mode, run) {
  try {
    const answers = (await store()).transaction("answers", mode).objectStore("answers");
    return await new Promise((done, fail) => {
      const result = run(answers);
      result.onsuccess = () => done(result.result);
      result.onerror = () => fail(result.error);
    });
  } catch {
    return undefined;
  }
}

const waiting = new Map(); // Two taps on the same thing make one paid call.

/* The sample book's answers come with it, so they are free, instant and never run out. */
let ready = null; // A promise of them while the sample is open.
export function useSaved(url) {
  ready = url ? fetch(url).then((response) => (response.ok ? response.json() : null)).catch(() => null) : null;
}
const nameOf = (path, { action = "translate", text, sentence = "", help_language: into }) => [action, into, text, sentence].join("|");
/** Questions about the sample: [{ question, answer, line }], or null. line is a position in the book. */
export const savedQuestions = async (language) => (await ready)?.questions?.[language] || null;

async function ask(path, body, quiet) {
  const own = ready && body.text && (await ready)?.answers?.[nameOf(path, body)];
  if (own) return { unsure: false, ...own, saved: true };
  const key = JSON.stringify([VERSION, path, body]);
  const known = await saved("readonly", (answers) => answers.get(key));
  if (known) return { ...known, saved: true };
  if (!waiting.has(key)) {
    waiting.set(key, send(path, body, key, quiet).finally(() => waiting.delete(key)));
  }
  return { ...(await waiting.get(key)), saved: false };
}

async function send(path, body, key, quiet) {
  let response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Rebound could not be reached. Check your connection and try again.");
  }
  const answer = await response.json().catch(() => ({}));
  if (response.status === 401 && !quiet) dispatchEvent(new CustomEvent("rebound-sign-in", { detail: path }));
  if (!response.ok) throw new Error(answer.message || "I couldn't get that. Please try again.");
  await saved("readwrite", (answers) => answers.put(answer, key));
  return answer;
}

/** { unsure, meaning, simpler?, translation? } */
export function meaning({ word, sentence, paragraph, language, helpLanguage }) {
  return ask("/api/help", {
    action: "meaning", text: word, sentence, paragraph, language, help_language: helpLanguage,
  });
}

/** action is explain, simplify or summarise. Returns { unsure, answer }. */
export function help({ action, text, paragraph, language, helpLanguage }) {
  return ask("/api/help", { action, text, paragraph, language, help_language: helpLanguage });
}

/** { answer } */
export function translate({ text, language, helpLanguage }) {
  return ask("/api/translate", { text, language, help_language: helpLanguage });
}

// lines: only what the reader has read. The reader's place decides that, before anything is sent.
const story = ({ lines, language, helpLanguage }) => ({ lines, language, help_language: helpLanguage });

/** { unsure, points }: the story so far. */
export const recap = (about) => ask("/api/recap", story(about));
/** { unsure, answer, line }: line is a place in lines. */
export const answer = (question, about) => ask("/api/ask", { ...story(about), question });
/** { unsure, questions: [{ question, answer, line }] } */
export const questions = (about) => ask("/api/recall", story(about));
/** { result: "yes" | "partly" | "not_yet" } */
export const check = (body) => ask("/api/recall/check", body);
/** { moods }, one for each paragraph. Nobody asked for these, so they never open the sign-in box. */
export const moods = (paragraphs) => ask("/api/moods", { paragraphs }, true);

/** What was said into the microphone: { heard, language, command }. Never kept. */
export async function hear(recording, seconds) {
  const form = new FormData();
  form.append("seconds", String(Math.ceil(seconds)));
  form.append("audio", recording, "question");
  let response;
  try {
    response = await fetch("/api/voice", { method: "POST", body: form });
  } catch {
    throw new Error("Rebound could not be reached. Check your connection and try again.");
  }
  const said = await response.json().catch(() => ({}));
  if (response.status === 401) dispatchEvent(new CustomEvent("rebound-sign-in", { detail: "/api/voice" }));
  if (!response.ok) throw new Error(said.message || "I couldn't hear that. Please try again.");
  return said;
}

/** Split a sentence into { text, isWord } pieces, so that each word can be tapped. */
export function words(sentence, language) {
  const pieces = new Intl.Segmenter(language, { granularity: "word" }).segment(sentence);
  return [...pieces].map(({ segment, isWordLike }) => ({ text: segment, isWord: Boolean(isWordLike) }));
}
