// Finding a place in the book, and understanding what has been read so far.
// app.js owns the book. It hands over what this file needs, as "reader".
import * as helper from "./help.js";

const LETTERS = 12_000; // Of the story, sent with one question.
const RECALL = 6_000; // Questions to remember by are about the last few pages.
const FOUND = 30; // Search results shown at once.

function make(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

/* --- Chapters --- */

const LOOKS_LIKE_ONE = /^(chapter|part|book|section|introduction|preface|prologue|epilogue|अध्याय|प्रकरण|भाग|खंड|परिच्छेद|प्रस्तावना|भूमिका|[ivxlc]+\b[.:]?|\d{1,3}\b)/i;

/** Chapters of the book: { title, position, page }. The PDF's own list is best; without one, the titles in the text. */
export function chaptersOf(sentences, blocks, outline) {
  const from = outline.map(({ title, page }) => ({
    title, page: page - 1, position: sentences.findIndex(({ source }) => source >= page - 1),
  })).filter(({ position }) => position >= 0);
  if (from.length > 1) return from;
  const titles = [];
  let after = -2;
  blocks.forEach(({ kind, first, count, source }, index) => {
    if (kind !== "title" || !count) return;
    const text = sentences.slice(first, first + count).map((sentence) => sentence.text).join(" ");
    // "Chapter 1" and the name below it are one.
    if (after === index - 1) titles.at(-1).title += `: ${text}`;
    else titles.push({ title: text, position: first, page: source });
    after = index;
  });
  const chapters = titles.filter(({ title }) => LOOKS_LIKE_ONE.test(title));
  return (titles.length > 60 && chapters.length > 2 ? chapters : titles).map((each) => ({ ...each, title: each.title.slice(0, 140) }));
}

/* --- What has been read --- */

const plain = (text) => text.normalize("NFKD").toLowerCase();
const SMALL = new Set("the and was were who what why when where how did does is are his her she him they that this with from for has had have about into".split(" "));

/**
 * Lines up to and including the last one the reader has reached. Nothing after it is ever sent, so no answer can
 * give the story away. The newest lines come first in importance; earlier ones are added when they share a word with
 * the question.
 */
export function readSoFar(sentences, last, { letters = LETTERS, question = "" } = {}) {
  const read = sentences.slice(0, last + 1);
  const chosen = new Set();
  let room = letters;
  const take = (position) => {
    const line = read[position];
    if (!line || chosen.has(position) || line.text.length + 6 > room) return false;
    chosen.add(position);
    room -= line.text.length + 6;
    return true;
  };
  const words = (plain(question).match(/[\p{L}\p{M}\p{N}]{3,}/gu) || []).filter((word) => !SMALL.has(word));
  const older = words.length ? room * 0.5 : 0;
  for (let at = read.length - 1; at >= 0 && room > older; at--) if (!take(at)) break;
  if (words.length) {
    const scored = read.map(({ text }, position) => ({ position, score: words.filter((word) => plain(text).includes(word)).length }));
    for (const { position } of scored.filter(({ score }) => score).sort((a, b) => b.score - a.score || b.position - a.position).slice(0, 40)) {
      for (const near of [position, position + 1, position - 1]) take(near);
    }
    for (let at = read.length - 1; at >= 0 && chosen.size < 390; at--) if (!chosen.has(at) && !take(at)) break;
  }
  const positions = [...chosen].sort((a, b) => a - b).slice(-400);
  return { positions, lines: positions.map((position) => read[position].text.slice(0, 600)) };
}

/* --- The Story and Find tabs --- */

/**
 * reader: { sentences(), chapters(), last(), languages(), page(), pages(), pageOf(position), jump(position), goToPage(number),
 *   hearButton(name, text, language), announce(text), startTalking(), stopTalking(), pictures() }
 */
export function createStory(reader) {
  let asked = 0; // Late answers to an older question are ignored.

  const about = (options) => {
    const { positions, lines } = readSoFar(reader.sentences(), reader.last(), options);
    if (!lines.length) throw new Error("You have not read anything yet. Open the book first.");
    return { positions, sent: { lines, ...reader.languages() } };
  };

  /* These three also answer in eyes-free mode, so they give plain text. */
  async function recap() {
    const { sent } = about();
    const { unsure, points } = await helper.recap(sent);
    return unsure ? [] : points;
  }
  async function answer(question, language) {
    const { positions, sent } = about({ question });
    const found = await helper.answer(question, { ...sent, ...(language && { helpLanguage: language }) });
    if (found.unsure) return null;
    return { text: found.answer, position: positions[found.line] };
  }
  const NOT_YET = "The part you have read does not say.";

  function lineCard(position) {
    const line = make("button", "", "card");
    line.append(make("span", `Page ${reader.pageOf(position) + 1}`, "note"));
    const quote = make("span", reader.sentences()[position].text, "quote");
    quote.lang = reader.languages().language;
    line.append(quote);
    line.addEventListener("click", () => reader.jump(position));
    return line;
  }

  /** Show that an answer is on its way, then the answer. work fills the area and returns what to announce. */
  async function show(area, work) {
    const mine = ++asked;
    const card = make("div", "", "card");
    card.append(make("p", "Looking…", "answer"));
    area.replaceChildren(card);
    let spoken;
    let parts;
    try {
      ({ parts, spoken } = await work());
    } catch (error) {
      parts = [make("p", spoken = error.message, "answer")];
    }
    if (mine !== asked || !area.isConnected) return;
    card.replaceChildren(...parts.filter((part) => !part.matches?.("button.card")));
    area.append(...parts.filter((part) => part.matches?.("button.card")));
    area.scrollIntoView({ block: "nearest" });
    reader.announce(spoken);
  }

  const showRecap = (area) => show(area, async () => {
    const points = await recap();
    const { helpLanguage } = reader.languages();
    if (!points.length) return { parts: [make("p", "There is not enough story yet to remind you of.", "answer")], spoken: "There is not enough story yet." };
    const list = make("ol", "", "points");
    list.lang = helpLanguage;
    list.append(...points.map((point) => make("li", point)));
    return { parts: [make("h2", "So far"), list, reader.hearButton("the story so far", points.join(" "), helpLanguage)], spoken: `So far: ${points.join(" ")}` };
  });

  const showAnswer = (area, question, language) => show(area, async () => {
    const found = await answer(question, language);
    const written = language || reader.languages().helpLanguage;
    const text = make("p", found?.text || NOT_YET, "answer");
    if (found) text.lang = written;
    return {
      parts: [make("p", question, "meta"), text, ...(found ? [reader.hearButton("this answer", found.text, written)] : []),
        ...(found?.position !== undefined ? [lineCard(found.position)] : [])],
      spoken: found?.text || NOT_YET,
    };
  });

  const SAID = { yes: "Yes, you remember it.", partly: "Partly. Here is the rest:", not_yet: "Not yet. Here it is:" };

  /** One question whose answer is on an earlier page, or null. anywhere: the pages on show will do as well. */
  async function oneQuestion(anywhere) {
    const { positions, sent } = about({ letters: RECALL });
    const saved = await helper.savedQuestions(sent.helpLanguage);
    const { questions = [] } = saved ? { questions: saved } : await helper.questions(sent);
    const known = questions.map(({ question, answer: right, line }) => ({
      question, answer: right, position: saved ? line : positions[line], language: sent.helpLanguage,
    })).filter(({ position }) => position <= reader.last());
    const before = known.filter(({ position }) => !reader.onShow(position));
    const pool = before.length || !anywhere ? before : known;
    const one = pool[Math.floor(Math.random() * pool.length)];
    return one ? { ...one, line: reader.sentences()[one.position].text } : null;
  }

  const showQuestions = (area) => show(area, async () => {
    const { positions, sent } = about({ letters: RECALL });
    const { unsure, questions } = await helper.questions(sent);
    if (unsure) return { parts: [make("p", "There is not enough story yet to ask about.", "answer")], spoken: "There is not enough story yet." };
    const items = questions.map(({ question, answer: right, line }, index) => {
      const item = make("div", "", "question");
      const label = make("label", `${index + 1}. ${question}`);
      label.lang = sent.helpLanguage;
      const box = make("textarea");
      box.rows = 2;
      box.maxLength = 900;
      label.append(box);
      const said = make("div", "", "said");
      said.setAttribute("aria-live", "polite"); // Orca skips role="status".
      const reveal = (words) => {
        const real = make("p", right);
        real.lang = sent.helpLanguage;
        said.replaceChildren(...(words ? [make("p", words, "answer")] : []), real, lineCard(positions[line]));
      };
      const check = make("button", "Check", "line-button");
      check.addEventListener("click", async () => {
        if (!box.value.trim()) return box.focus();
        said.replaceChildren(make("p", "Looking…"));
        try {
          const { result } = await helper.check({ question, answer: right, line: sent.lines[line], reply: box.value.trim() });
          reveal(SAID[result]);
        } catch (error) {
          said.replaceChildren(make("p", error.message));
        }
      });
      const give = make("button", "Show the answer", "line-button");
      give.addEventListener("click", () => reveal(""));
      const row = make("div", "", "row-of");
      row.append(check, give);
      item.append(label, row, said);
      return item;
    });
    return { parts: [make("h2", "Do you remember?"), ...items], spoken: `${questions.length} questions. ${questions[0].question}` };
  });

  let question = ""; // Kept while the reader looks at another tab.
  let shown = null; // The last answer, so turning a page does not take it away.
  let shownFor = null;

  function storyTab(summarise) {
    const area = shownFor === reader.book() ? shown : make("div", "", "answers");
    shown = area;
    shownFor = reader.book();
    const button = (name, run) => {
      const one = make("button", name, "line-button");
      one.addEventListener("click", run);
      return one;
    };
    const rows = make("div", "", "row-of");
    rows.append(button("Catch me up", () => showRecap(area)), button("Test my memory", () => reader.test(area)), button("Three questions", () => showQuestions(area)),
      button(reader.visible() === 1 ? "Summarise this page" : "Summarise these pages", () => summarise(area)), ...reader.pictures());

    const form = make("form", "", "ask");
    const label = make("label", "Ask about what you have read");
    const box = make("input");
    box.id = "question";
    box.maxLength = 400;
    box.value = question;
    box.autocomplete = "off";
    box.addEventListener("input", () => { question = box.value; });
    label.append(box);
    const send = make("button", "Ask", "main-button");
    const talk = make("button", "Speak", "line-button");
    talk.type = "button";
    talk.id = "talk";
    talk.addEventListener("click", () => (talk.dataset.on ? reader.stopTalking() : reader.startTalking()));
    const two = make("div", "", "row-of");
    two.append(send, talk);
    form.append(label, two, make("p", "Answers come only from the pages you have reached, so nothing is given away.", "note"));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (box.value.trim()) showAnswer(area, box.value.trim());
      else box.focus();
    });
    return [rows, form, area];
  }

  /* Finding a place */

  let looked = ""; // The last search.

  function findTab() {
    const go = make("form", "", "go");
    const number = make("label", `Page, 1 to ${reader.pages()}`);
    const box = make("input");
    box.type = "number";
    box.min = 1;
    box.max = reader.pages();
    box.inputMode = "numeric";
    box.id = "page-number";
    number.append(box);
    go.noValidate = true;
    go.append(number, make("button", "Go", "line-button"));
    go.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!reader.goToPage(Number(box.value))) {
        reader.announce(`Choose a page from 1 to ${reader.pages()}.`);
        box.select();
      }
    });

    const search = make("form", "", "go");
    search.role = "search";
    const words = make("label", "Words in this book");
    const wanted = make("input");
    wanted.type = "search";
    wanted.id = "search";
    wanted.value = looked;
    words.append(wanted);
    search.append(words, make("button", "Search", "line-button"));
    const results = make("div", "", "answers");
    const status = make("p", "", "note");
    status.setAttribute("aria-live", "polite"); // Orca skips role="status".
    search.addEventListener("submit", (event) => {
      event.preventDefault();
      looked = wanted.value.trim();
      showFound();
    });

    function showFound(most = FOUND) {
      if (!looked) return results.replaceChildren(), status.textContent = "";
      const needle = plain(looked);
      const found = reader.sentences().flatMap(({ text }, position) => (plain(text).includes(needle) ? [position] : []));
      status.textContent = found.length ? `${found.length} ${found.length === 1 ? "line" : "lines"} found` : "Nothing was found. Check the spelling, or try one word.";
      results.replaceChildren(...found.slice(0, most).map((position) => {
        const card = lineCard(position);
        const quote = card.querySelector(".quote");
        const { text } = reader.sentences()[position];
        const at = text.toLowerCase().indexOf(looked.toLowerCase());
        if (at >= 0) quote.replaceChildren(text.slice(Math.max(0, at - 70), at).replace(/^\S*\s/, at > 70 ? "…" : "$&"), make("mark", text.slice(at, at + looked.length)), text.slice(at + looked.length, at + 130));
        return card;
      }));
      if (found.length > most) {
        const more = make("button", "Show more", "line-button");
        more.addEventListener("click", () => showFound(most + FOUND));
        results.append(more);
      }
    }
    showFound();

    const chapters = reader.chapters();
    const list = make("ol", "", "chapters");
    const here = chapters.findLastIndex(({ position }) => position <= reader.place());
    list.append(...chapters.map(({ title, position, page }, index) => {
      const item = make("li");
      const link = make("button", title);
      link.lang = reader.languages().language;
      link.append(make("span", `Page ${(reader.pageOf(position) ?? page) + 1}`, "note"));
      if (index === here) link.setAttribute("aria-current", "true");
      link.addEventListener("click", () => reader.jump(position, page));
      item.append(link);
      return item;
    }));
    return [search, status, results, go, make("h2", "Chapters"), chapters.length ? list : make("p", "This book does not list its chapters. Go to a page or search instead.", "note")];
  }

  return { storyTab, findTab, recap, oneQuestion, answer, NOT_YET, ask(text, language) { question = text; if (shown) showAnswer(shown, text, language); }, show };
}
