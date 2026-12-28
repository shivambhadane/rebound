// The rebound: when you come back to a book it asks one thing about what you read. If you forgot, the pages turn
// back to the line that says so. app.js owns the book, and hands over what this file needs as "reader".
import * as helper from "./help.js";
import { dictate } from "./listen.js";

const $ = (id) => document.getElementById(id);
const AWAY = 20 * 60 * 1000; // A shorter break is not long enough to forget.
const SETTLE = 1200; // Let the book open first.

/**
 * reader: { question(anywhere), jump(position), listen(position), quiet(), pageOf(position), low(position), announce(text), home() }
 * quiet() is true when nothing else has the reader's attention.
 */
export function createRebound(reader) {
  const box = $("rebound");
  let asked = null; // { question, answer, line, position, language }
  let mic = null; // While the reader is speaking.
  let turn = 0; // Goes up when a card opens or closes, so late answers are ignored.

  function show(found) {
    asked = found;
    turn++;
    $("rebound-question").textContent = found.question;
    $("rebound-question").lang = $("rebound-reply").lang = found.language;
    $("rebound-reply").value = "";
    $("rebound-said").replaceChildren();
    $("rebound-form").hidden = $("rebound-forgot").hidden = false;
    $("rebound-listen").hidden = true;
    box.classList.remove("high");
    $("rebound-close").textContent = "Not now";
    const free = reader.home().contains(document.activeElement) || document.activeElement === document.body;
    box.hidden = false;
    // The keyboard goes to the question, unless the reader has already begun something else.
    if (free) $("rebound-title").focus({ preventScroll: true });
    else reader.announce(`Before you go on: ${found.question}`);
  }

  function close() {
    if (box.hidden) return false;
    const inside = box.contains(document.activeElement);
    turn++;
    mic?.stop();
    mic = asked = null;
    box.hidden = true;
    if (inside) reader.home().focus({ preventScroll: true });
    return true;
  }

  function say(...words) {
    $("rebound-said").replaceChildren(...words.map((text, index) => {
      const line = document.createElement("p");
      line.textContent = text;
      if (index) line.lang = asked.language;
      return line;
    }));
  }

  /** Show the answer, and turn the pages back to its line unless the reader knew it. */
  function reveal(words, back) {
    const { answer, position } = asked;
    $("rebound-form").hidden = $("rebound-forgot").hidden = true;
    $("rebound-listen").hidden = !back;
    $("rebound-close").textContent = back ? "Close" : "Carry on";
    if (back) reader.jump(position);
    box.classList.toggle("high", back && reader.low(position)); // The card must not cover the line.
    say(back ? `${words} It is on page ${reader.pageOf(position) + 1}.` : words, answer);
    (back ? $("rebound-listen") : $("rebound-close")).focus({ preventScroll: true });
  }

  async function check(reply) {
    const mine = turn;
    const { question, answer, line } = asked;
    say("Looking…");
    let result;
    try {
      ({ result } = await helper.check({ question, answer, line, reply }));
    } catch { /* The line itself is still the best answer. */ }
    if (mine !== turn) return;
    if (result === "yes") reveal("Yes, you remember it.", false);
    else reveal({ partly: "You have part of it. Here is the rest.", not_yet: "Not quite. The book remembers." }[result] || "Here is the line.", true);
  }

  $("rebound-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const reply = $("rebound-reply").value.trim();
    if (reply) check(reply);
    else $("rebound-reply").focus();
  });
  $("rebound-forgot").addEventListener("click", () => reveal("That happens. The book remembers.", true));
  $("rebound-close").addEventListener("click", close);
  $("rebound-listen").addEventListener("click", () => {
    const { position } = asked;
    close();
    reader.listen(position);
  });
  $("rebound-mic").addEventListener("click", async () => {
    if (mic) return mic.stop(); // Send it now.
    const mine = turn;
    mic = dictate();
    $("rebound-mic").setAttribute("aria-pressed", "true");
    say("Listening…");
    let heard = "";
    let problem = "I didn’t hear anything. Try again, or type your answer.";
    try {
      heard = await mic.words;
    } catch (error) {
      problem = error.message;
    }
    $("rebound-mic").setAttribute("aria-pressed", "false");
    if (mine !== turn) return;
    mic = null;
    if (!heard) return say(problem);
    $("rebound-reply").value = heard;
    check(heard);
  });
  box.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    close();
  });

  return {
    close,
    /** The reader has come back. since is when they last opened the book, or 0 to ask at once. */
    async welcome(since) {
      if (Date.now() - since < AWAY) return;
      const mine = ++turn;
      const [found] = await Promise.all([reader.question(false).catch(() => null), new Promise((done) => setTimeout(done, SETTLE))]);
      if (found && mine === turn && reader.quiet()) show(found);
    },
    /** The reader asked for a question. Gives false when there is nothing to ask about yet. */
    async test() {
      const mine = ++turn;
      const found = await reader.question(true);
      if (found && mine === turn) show(found);
      return Boolean(found);
    },
  };
}
