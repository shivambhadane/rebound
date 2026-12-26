// Listening without looking: tones, the device's own voice, speaking to the book, and eyes-free mode.
// app.js owns the book. It hands over what this file may do with it, as "reader".
import { hear } from "./help.js";

const $ = (id) => document.getElementById(id);

// Phones allow sound only from a tap, and a clip can arrive long after it. Playing silence in the tap itself opens the way.
export const SILENCE = `data:audio/wav;base64,${btoa(`RIFF\x44\x03\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\x20\x03\0\0${"\x80".repeat(800)}`)}`;

/* --- Tones: a sign for the ears, when words would be too slow --- */

const TUNES = { // [pitch, start, length] for each note
  listening: [[523, 0, 0.09], [784, 0.1, 0.16]],
  heard: [[784, 0, 0.09], [523, 0.1, 0.16]],
  thinking: [[440, 0, 0.05]],
  done: [[659, 0, 0.08], [880, 0.09, 0.18]],
  edge: [[196, 0, 0.14]],
  sorry: [[247, 0, 0.14], [196, 0.16, 0.24]],
};
let sounds;
export function tone(name) {
  try {
    sounds ??= new AudioContext();
    sounds.resume();
    for (const [pitch, start, length] of TUNES[name]) {
      const note = sounds.createOscillator();
      const loud = sounds.createGain();
      const from = sounds.currentTime + start;
      note.frequency.value = pitch;
      loud.gain.setValueAtTime(0, from);
      loud.gain.linearRampToValueAtTime(0.16, from + 0.012);
      loud.gain.exponentialRampToValueAtTime(0.001, from + length);
      note.connect(loud).connect(sounds.destination);
      note.start(from);
      note.stop(from + length + 0.02);
    }
  } catch { /* A device without tones still has the words. */ }
}

/* --- The device's own voice: free, and it works without a connection --- */

const synth = window.speechSynthesis;
synth?.getVoices(); // Some browsers only start loading them now.

/** The best voice this device has for a language, or null. */
export function deviceVoice(language) {
  const code = language.startsWith("od") ? "or" : language.slice(0, 2);
  const own = (synth?.getVoices() || []).filter(({ lang }) => lang.toLowerCase().replace("_", "-").split("-")[0] === code);
  const indian = own.filter(({ lang }) => /in$/i.test(lang));
  return [...indian, ...own].find(({ localService }) => localService) || indian[0] || own[0] || null;
}

let speaking = null; // Kept, or some browsers drop it halfway and never say it ended.
/** Say something with the device's voice. The promise gives true when it was said to the end. */
export function utter(text, language, { rate = 1, onstart, onword } = {}) {
  return new Promise((done) => {
    const line = speaking = new SpeechSynthesisUtterance(text);
    line.voice = deviceVoice(language);
    line.lang = line.voice?.lang || language;
    line.rate = rate;
    line.onstart = () => onstart?.();
    line.onboundary = ({ charIndex }) => onword?.(charIndex);
    line.onend = () => done(speaking === line);
    line.onerror = () => done(false);
    synth.cancel();
    synth.speak(line);
  });
}
export function hushDevice() {
  speaking = null;
  synth?.cancel();
}

/* --- Saying things that are not the story --- */

const mouth = new Audio();
let turn = 0; // Counts what is said, so a newer line stops an older one.

export function hush() {
  turn++;
  mouth.pause();
  hushDevice();
}

/** Say a message: with the device's voice when it has one, because that is free and quick, or else with the storyteller's. */
export async function say(text, language, { clip, rate = 1 }) {
  hush();
  const mine = turn;
  // A clip can hold 600 letters.
  const parts = text.match(/[^.?!।]{1,480}(?:[.?!।]+|$|\s)/g) || [text];
  const lines = parts.reduce((all, part) => {
    if (all.length && all.at(-1).length + part.length < 480) all[all.length - 1] += part;
    else all.push(part);
    return all;
  }, []).map((line) => line.trim()).filter((line) => /[\p{L}\p{N}]/u.test(line));
  for (const line of lines) {
    if (deviceVoice(language)) {
      if (!(await utter(line, language, { rate }))) return false;
    } else {
      try {
        const sound = await clip(line, language);
        if (mine !== turn) return false;
        const url = URL.createObjectURL(sound);
        mouth.src = url;
        mouth.playbackRate = rate;
        await mouth.play();
        await new Promise((done) => { mouth.onended = mouth.onpause = mouth.onerror = done; });
        URL.revokeObjectURL(url);
      } catch {
        if (mine === turn) tone("sorry");
        return false;
      }
    }
    if (mine !== turn) return false;
  }
  return true;
}

/* --- The microphone --- */

const LONGEST = 25; // Seconds in one question.
const QUIET = 0.008; // Nobody spoke if the loudest moment is below this. Silence must not be sent: it costs money, and comes back as made-up words.
const KINDS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

/** Measure how loud it gets. Returns stop(), which gives the loudest moment from 0 to 1, or null when this browser cannot tell. */
function measure(stream) {
  try {
    sounds ??= new AudioContext();
    sounds.resume();
    const from = sounds.createMediaStreamSource(stream);
    const meter = sounds.createAnalyser();
    from.connect(meter);
    const wave = new Float32Array(meter.fftSize);
    let loudest = null;
    const look = setInterval(() => {
      if (sounds.state !== "running") return;
      meter.getFloatTimeDomainData(wave);
      loudest = wave.reduce((most, value) => Math.max(most, Math.abs(value)), loudest ?? 0);
    }, 40);
    return () => {
      clearInterval(look);
      from.disconnect();
      return loudest;
    };
  } catch {
    return () => null;
  }
}

/** Start recording. Returns stop(), which gives { recording, seconds, silent }. Throws an Error written for the reader. */
async function record(tooLong) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    throw new Error("This browser cannot use the microphone here. You can type your question instead.");
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (error) {
    throw new Error(error.name === "NotFoundError" ? "No microphone was found on this device."
      : "The microphone is blocked. Allow it in your browser’s settings for this site, then try again.");
  }
  const kind = KINDS.find((type) => MediaRecorder.isTypeSupported(type));
  const machine = new MediaRecorder(stream, { ...(kind && { mimeType: kind }), audioBitsPerSecond: 32_000 });
  const pieces = [];
  const from = performance.now();
  machine.ondataavailable = ({ data }) => pieces.push(data);
  const stopped = new Promise((done) => { machine.onstop = done; });
  machine.start();
  const loudest = measure(stream);
  const limit = setTimeout(tooLong, LONGEST * 1000);
  return async () => {
    clearTimeout(limit);
    const silent = (loudest() ?? 1) < QUIET;
    const seconds = (performance.now() - from) / 1000;
    if (machine.state !== "inactive") machine.stop();
    await stopped;
    for (const track of stream.getTracks()) track.stop();
    return { recording: new Blob(pieces, { type: machine.mimeType.split(";")[0] }), seconds, silent };
  };
}

/* --- Speaking to the book --- */

// Every Indian script keeps its ten digits in a row, from a place that ends in 6: ५ is 5.
const indianDigit = (digit) => (digit.charCodeAt(0) & 15) - 6;

const HELP = "Tap to play or pause. Tap twice to hear a sentence again. Swipe left for the next sentence, and right to go back. "
  + "Swipe up for the next paragraph, and down to go back. Swipe with two fingers to turn the page. "
  + "Hold and speak to ask me anything. You can say: where am I, explain this, what has happened so far, faster, "
  + "bookmark this, or go to page ten. Say leave to go back to the book.";
const NOTHING = "I didn’t hear anything. Hold, speak, then let go.";
const KEYS = "Space plays and pauses. The left and right arrows move by sentence, and up and down by paragraph. N and P turn the page. "
  + "R repeats. W says where you are. X explains. S gives a short summary. C catches you up. Plus and minus change the speed. "
  + "Hold V and speak to ask me anything. Escape leaves.";

/**
 * reader does the work on the book. Moves return false at either end. Those that answer return { text, language }.
 * Returns { open, close, isOpen, startTalking, stopTalking, talking }.
 */
export function createListening(reader) {
  const box = $("eyes");
  const big = $("eyes-big");
  const isOpen = () => box.open;
  const english = "en-IN";

  let wasPlaying = false; // The story goes on after an answer, from the start of its sentence.
  let busy = 0; // Counts requests, so a late answer to an older one stays quiet.

  /** Give the reader a message, by voice in eyes-free mode and on the page elsewhere. */
  async function tell(text, language = english, brief = false) {
    if (!isOpen()) return reader.show(text, language, brief);
    $("eyes-text").textContent = text;
    $("eyes-text").lang = language;
    return say(text, language, { clip: reader.clip });
  }

  function interrupt() {
    if (reader.playing()) {
      wasPlaying = true;
      reader.pause();
    }
    hush();
    return ++busy;
  }
  function goOn(mine) {
    if (mine !== busy) return;
    if (wasPlaying) reader.play();
    wasPlaying = false;
  }

  /** Wait for an answer. A soft tick says that it is on its way. */
  async function waitFor(work) {
    const tick = isOpen() && setInterval(() => tone("thinking"), 1100);
    try {
      return await work;
    } catch (error) {
      tone("sorry");
      return { text: error.message, language: english };
    } finally {
      clearInterval(tick);
    }
  }
  async function answer(question, brief = false) {
    const mine = interrupt();
    if (isOpen()) state("Thinking");
    const { text, language } = await waitFor(question());
    if (mine !== busy) return;
    state();
    await tell(text, language, brief);
    if (!isOpen() && !brief) wasPlaying = false; // They are reading the answer now.
    goOn(mine);
  }
  /** Say something short, then go on. */
  const mention = (text) => answer(async () => ({ text, language: english }), true);

  function move(step) {
    hush();
    busy++;
    wasPlaying = false;
    if (step() === false) tone("edge");
  }

  const actions = {
    play: () => { wasPlaying = false; reader.play(); },
    pause: () => { wasPlaying = false; tone("done"); reader.pause(); },
    repeat: () => { wasPlaying = false; reader.play(); },
    next: () => move(() => reader.sentence(1)),
    back: () => move(() => reader.sentence(-1)),
    down: () => move(() => reader.paragraph(1)),
    up: () => move(() => reader.paragraph(-1)),
    next_page: () => move(() => reader.page(1)),
    previous_page: () => move(() => reader.page(-1)),
    next_chapter: () => move(() => reader.chapter(1)),
    where: () => mention(reader.where()),
    explain: () => answer(reader.explain),
    summarise: () => answer(reader.summarise),
    recap: () => answer(reader.recap),
    highlight: () => { tone("done"); mention(reader.highlight()); },
    bookmark: () => { tone("done"); mention(reader.bookmark()); },
    faster: () => mention(reader.speed(1)),
    slower: () => mention(reader.speed(-1)),
    help: () => (isOpen() ? mention(matchMedia("(hover: hover)").matches ? KEYS : HELP) : reader.help()),
    leave: () => (isOpen() ? close() : reader.leave()),
  };

  /** Do what was said. */
  async function obey({ heard, command, language }) {
    if (command === "question") return reader.ask && answer(() => reader.ask(heard, language || undefined));
    if (command === "go_to_page") {
      const number = Number(heard.match(/\p{Nd}+/u)?.[0].replace(/[^0-9]/g, indianDigit) ?? NaN);
      if (!number) return mention("Which page? Hold and say, for example: go to page twelve.");
      return reader.goToPage(number) ? mention(reader.where()) : mention(`There is no page ${number}. This book has ${reader.pages()} pages.`);
    }
    if (actions[command]) return actions[command]();
    tone("sorry");
    mention(heard ? `I heard: ${heard.replace(/[.?!।]+$/, "")}. I am not sure what you want. Please say it another way.` : NOTHING);
  }

  let recorder = null; // A promise of stop(), while the reader is speaking.
  function startTalking() {
    if (recorder) return;
    interrupt();
    state("Listening");
    const mine = recorder = record(() => stopTalking());
    mine.then(() => recorder === mine && tone("listening")).catch(() => {}); // stopTalking() reports it.
  }
  async function stopTalking() {
    if (!recorder) return;
    const mine = busy;
    const mic = recorder;
    recorder = null;
    let said;
    try {
      const { recording, seconds, silent } = await (await mic)();
      tone("heard");
      if (seconds < 0.4) {
        state();
        return mention("Hold while you speak, then let go.");
      }
      if (silent) {
        state();
        return mention(NOTHING);
      }
      state("Thinking");
      said = await waitFor(hear(recording, seconds));
      if (mine !== busy) return;
    } catch (error) {
      tone("sorry");
      state();
      await tell(error.message);
      return goOn(mine);
    }
    state();
    if (said.text) { // It went wrong, and this says how.
      await tell(said.text);
      return goOn(mine);
    }
    if (isOpen()) $("eyes-text").textContent = `“${said.heard}”`;
    obey(said);
  }

  /* The screen of eyes-free mode */

  let shownState = "";
  function state(name) {
    shownState = name || (reader.playing() ? "Playing" : "Paused");
    $("eyes-state").textContent = shownState;
    box.dataset.state = shownState.toLowerCase();
    $("eyes-ask").textContent = recorder ? "Stop and send" : "Ask";
    reader.talking?.(Boolean(recorder));
  }

  async function open() {
    if (isOpen()) return;
    const going = reader.playing();
    if (going) reader.pause();
    box.showModal();
    big.focus();
    state();
    const known = reader.known();
    const hello = known ? "Welcome back." : "Listen without looking.";
    const keys = matchMedia("(hover: hover)").matches;
    const how = known ? `${keys ? "Press Space to go on, or hold V" : "Tap to go on, or hold"} and ask what has happened so far.` : keys
      ? "Press Space to listen. Hold V and speak to ask me anything. Press the question mark to hear every key."
      : "Tap to listen. Hold and speak to ask me anything. Hold and say help to hear more.";
    const mine = ++busy;
    wasPlaying = going;
    await tell(`${hello} ${reader.where()} ${going ? "" : how}`);
    goOn(mine);
  }
  const close = () => box.close();
  // Escape comes here too, so the microphone is always let go.
  box.addEventListener("close", () => {
    hush();
    busy++;
    recorder?.then((stop) => stop()).catch(() => {});
    recorder = null;
    reader.closed();
  });

  const toggle = () => {
    hush();
    busy++;
    if (reader.playing()) reader.pause();
    else reader.play();
    wasPlaying = false;
  };

  // The whole screen is one button. Fingers can also swipe and hold on it.
  const fingers = new Map();
  let most = 0;
  let holding = 0;
  let tapped = 0;
  let touched = 0;
  big.addEventListener("pointerdown", (event) => {
    if (event.button) return;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    most = Math.max(most, fingers.size);
    try { big.setPointerCapture(event.pointerId); } catch { /* It has already gone. */ }
    clearTimeout(holding);
    if (fingers.size === 1) holding = setTimeout(startTalking, 480);
  });
  big.addEventListener("pointermove", (event) => {
    const from = fingers.get(event.pointerId);
    if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > 16) clearTimeout(holding);
  });
  const lift = (event) => {
    const from = fingers.get(event.pointerId);
    if (!from) return;
    fingers.delete(event.pointerId);
    clearTimeout(holding);
    touched = event.timeStamp;
    if (recorder) {
      most = 0;
      return stopTalking();
    }
    if (fingers.size) return; // Wait for the last finger.
    const [x, y, count] = [event.clientX - from.x, event.clientY - from.y, most];
    most = 0;
    if (event.type === "pointercancel") return;
    reader.unlock();
    if (Math.max(Math.abs(x), Math.abs(y)) > 48) {
      if (Math.abs(x) > Math.abs(y)) return (count > 1 ? (x < 0 ? actions.next_page : actions.previous_page) : x < 0 ? actions.next : actions.back)();
      return count > 1 ? undefined : (y < 0 ? actions.down : actions.up)();
    }
    if (tapped) {
      clearTimeout(tapped);
      tapped = 0;
      return actions.repeat();
    }
    tapped = setTimeout(() => {
      tapped = 0;
      toggle();
    }, 270);
  };
  big.addEventListener("pointerup", lift);
  big.addEventListener("pointercancel", lift);
  // From the keyboard or a screen reader. A finger or mouse was dealt with above.
  big.addEventListener("click", (event) => {
    if (event.timeStamp - touched < 700 || recorder) return;
    reader.unlock();
    toggle();
  });
  big.addEventListener("contextmenu", (event) => event.preventDefault());

  $("eyes-ask").addEventListener("click", () => (recorder ? stopTalking() : startTalking()));
  $("eyes-keys").addEventListener("click", (event) => {
    const { does } = event.target.closest("button")?.dataset || {};
    if (does) actions[does]();
  });

  const SHORTCUTS = {
    arrowright: "next", arrowleft: "back", arrowdown: "down", arrowup: "up", n: "next_page", p: "previous_page",
    pagedown: "next_page", pageup: "previous_page", r: "repeat", w: "where", x: "explain", s: "summarise", c: "recap",
    h: "highlight", b: "bookmark", "+": "faster", "=": "faster", "-": "slower", "?": "help", e: "leave",
  };
  box.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "v") {
      if (!event.repeat) startTalking();
    } else if (SHORTCUTS[key]) actions[SHORTCUTS[key]]();
    else return;
    event.preventDefault();
  });
  addEventListener("keyup", (event) => {
    if (event.key.toLowerCase() === "v") stopTalking();
  });
  addEventListener("blur", () => recorder && !isOpen() && stopTalking());

  return {
    open, close, isOpen, startTalking, stopTalking, does: (name) => actions[name](),
    /** app.js says when the voice starts, stops or changes. */
    update: () => { if (!recorder && shownState !== "Thinking") state(); },
  };
}
