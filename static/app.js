const $ = (id) => document.getElementById(id);
const MAX_BYTES = 20 * 1024 * 1024;
const OFFLINE = "Rebound could not be reached. Check your connection and try again.";

function announce(message) {
  $("announce").textContent = message;
}

function show(view) {
  for (const id of ["add", "wait", "reader"]) $(id).hidden = id !== view;
}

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
  $("file-name").textContent = $("file").files[0]?.name || "Choose a PDF or photo";
  $("add-error").textContent = "";
});
for (const type of ["dragenter", "dragover"]) $("drop").addEventListener(type, () => $("drop").classList.add("over"));
for (const type of ["dragleave", "drop"]) $("drop").addEventListener(type, () => $("drop").classList.remove("over"));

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
    $("add-button").textContent = "Make it readable";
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

async function openBook() {
  const id = decodeURIComponent(location.hash.slice(1));
  const thisVisit = ++visit;
  stop();
  book = null;
  document.title = "Rebound";
  if (!id) return show("add");

  while (thisVisit === visit) {
    let found;
    try {
      found = await (await request(`/api/books/${encodeURIComponent(id)}`)).json();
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

/* --- The page --- */

let sentences = []; // Every sentence in the book: { page, url, text }
let pageIndex = 0;
let current = -1; // Position in sentences.

function startReading(found) {
  book = found;
  sentences = book.pages.flatMap((page, index) =>
    page.paragraphs.flatMap((paragraph, p) =>
      paragraph.sentences.map((text, s) => ({
        page: index, text, url: `/api/books/${book.id}/audio/${page.number}/${p}/${s}`,
      }))));
  document.title = `${book.title} · Rebound`;
  $("book-title").textContent = book.title;
  $("book-notice").textContent = book.message || "";
  $("book-notice").hidden = !book.message;
  current = -1;
  show("reader");
  showPage(sentences[0].page);
  $("story").focus({ preventScroll: true });
  announce("Your book is ready. Press Space to listen.");
}

function showPage(index) {
  pageIndex = index;
  const page = book.pages[index];
  let position = sentences.findIndex((sentence) => sentence.page === index);
  const story = $("story");
  story.lang = book.language;
  story.replaceChildren(...page.paragraphs.map((paragraph) => {
    const block = document.createElement(paragraph.kind === "title" ? "h2" : "p");
    for (const text of paragraph.sentences) {
      const span = document.createElement("span");
      span.className = "sentence";
      span.tabIndex = -1;
      span.dataset.position = position++;
      span.textContent = text;
      block.append(span, " ");
    }
    return block;
  }));
  if (!page.paragraphs.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.lang = "en";
    empty.textContent = "No text was found on this page. Show the original to check it.";
    story.append(empty);
  }
  // A running title, except above the title itself.
  $("book-title").hidden = page.paragraphs[0]?.kind === "title";
  $("page-number").textContent = `Page ${index + 1} of ${book.pages.length}`;
  $("page-back").disabled = index === 0;
  $("page-next").disabled = index === book.pages.length - 1;
  markCurrent();
  showOriginal();
  scrollTo(0, 0);
}

function turnTo(index) {
  if (!book?.pages[index]) return;
  stop();
  current = -1;
  showPage(index);
  announce(`Page ${index + 1} of ${book.pages.length}`);
}
$("page-back").addEventListener("click", () => turnTo(pageIndex - 1));
$("page-next").addEventListener("click", () => turnTo(pageIndex + 1));

const spanAt = (position) => $("story").querySelector(`[data-position="${position}"]`);

function markCurrent() {
  const old = $("story").querySelector(".current");
  old?.classList.remove("current");
  old?.removeAttribute("aria-current");
  const span = spanAt(current);
  span?.classList.add("current");
  span?.setAttribute("aria-current", "true");
  // One tab stop for the text; the arrow keys move from sentence to sentence.
  const stops = $("story").querySelectorAll(".sentence");
  for (const stop of stops) stop.tabIndex = -1;
  if (stops.length) (span || stops[0]).tabIndex = 0;
  return span;
}

/* --- The original --- */

function showOriginal() {
  const open = $("original-button").getAttribute("aria-expanded") === "true";
  $("original").hidden = !open;
  $("spread").classList.toggle("beside", open);
  if (!open || !book) return;
  const number = book.pages[pageIndex].number;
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
  const open = $("original-button").getAttribute("aria-expanded") !== "true";
  $("original-button").setAttribute("aria-expanded", open);
  $("original-button").textContent = open ? "Hide original" : "Show original";
  showOriginal();
});

/* --- Narration --- */

const audio = new Audio();
let state = "idle"; // idle | loading | playing | paused
let ready = { position: -1, url: "", loading: null }; // The next clip, fetched early.

function setState(next) {
  state = next;
  const active = next === "loading" || next === "playing";
  $("play-icon").setAttribute("d", active ? "M6 4h4v16H6zM14 4h4v16h-4z" : "M7 4v16l13-8z");
  $("play-label").textContent = { idle: "Listen", loading: "Loading…", playing: "Pause", paused: "Continue" }[next];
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
  $("audio-message").textContent = "";
  current = position;
  if (sentence.page !== pageIndex) showPage(sentence.page);
  const span = markCurrent();
  if ($("story").contains(document.activeElement)) span.focus({ preventScroll: true });
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const box = span.getBoundingClientRect();
  if (box.top < 60 || box.bottom > innerHeight - 110) {
    span.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  }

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
audio.addEventListener("ended", () => {
  if (sentences[current + 1]) return speak(current + 1);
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
    const first = sentences.findIndex((sentence) => sentence.page >= pageIndex);
    const focused = document.activeElement?.dataset?.position;
    if (focused !== undefined) speak(Number(focused));
    else speak(current >= 0 ? current : first);
  }
}

function step(by) {
  const first = sentences.findIndex((sentence) => sentence.page >= pageIndex);
  speak(current < 0 ? first : Math.min(Math.max(current + by, 0), sentences.length - 1));
}

$("play").addEventListener("click", toggle);
$("sentence-back").addEventListener("click", () => step(-1));
$("sentence-next").addEventListener("click", () => step(1));
$("story").addEventListener("click", (event) => {
  const span = event.target.closest(".sentence");
  // Leave the click alone when the reader is selecting text.
  if (span && getSelection().isCollapsed) speak(Number(span.dataset.position));
});

/* --- Keyboard --- */

document.addEventListener("keydown", (event) => {
  if (!book || event.ctrlKey || event.metaKey || event.altKey) return;
  const focused = document.activeElement;
  if (event.key === " " && !focused.closest("button, a, input")) {
    event.preventDefault();
    if (!event.repeat) toggle();
  }
  if (!focused.classList.contains("sentence")) return;
  const position = Number(focused.dataset.position);
  if (event.key === "Enter") speak(position);
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    spanAt(position + (event.key === "ArrowDown" ? 1 : -1))?.focus();
  }
});
// After a mouse click, let Space mean play or pause rather than press again.
$("reader").addEventListener("click", (event) => {
  if (event.detail > 0) event.target.closest("button")?.blur();
});

openBook();
