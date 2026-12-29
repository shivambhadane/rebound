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

/** Say a message: with the device's voice when it has one, because that is free and quick, or else with the storyteller's.
 * story: gets the sound of a line of the book, so the storyteller reads it. */
export async function say(text, language, { clip, rate = 1, story = null }) {
  hush();
  const mine = turn;
  // A clip can hold 600 letters.
  const parts = text.match(/[^.?!।]{1,480}(?:[.?!।]+|$|\s)/g) || [text];
  const lines = parts.reduce((all, part) => {
    if (all.length && all.at(-1).length + part.length < 480) all[all.length - 1] += part;
    else all.push(part);
    return all;
  }, []).map((line) => line.trim()).filter((line) => /[\p{L}\p{N}]/u.test(line));
  for (const line of story ? [text] : lines) {
    if (deviceVoice(language) && !story) {
      if (!(await utter(line, language, { rate }))) return false;
    } else {
      try {
        const sound = await (story ? story() : clip(line, language));
        if (mine !== turn) return false;
        const url = URL.createObjectURL(sound);
        mouth.src = url;
        mouth.playbackRate = rate;
        await mouth.play();
        await new Promise((done) => { mouth.onended = mouth.onpause = mouth.onerror = done; });
        URL.revokeObjectURL(url);
      } catch {
        if (mine !== turn) return false;
        if (story && deviceVoice(language)) return utter(line, language, { rate });
        tone("sorry");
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

/** Measure how loud it gets, and tell heard(level) all the time. Returns stop(), which gives the loudest moment from 0 to 1, or null when this browser cannot tell. */
function measure(stream, heard) {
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
      const level = wave.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
      loudest = Math.max(level, loudest ?? 0);
      heard?.(level);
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
async function record(tooLong, heard) {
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
  const loudest = measure(stream, heard);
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

const PAUSE = 1200; // This long without a voice ends what the reader says.
const WAIT = 8000; // This long without a word means that they have nothing to say.

/** Watches the loudness. voice() is called while the reader speaks, and quiet() when they have finished or never began. */
function listener(voice, quiet) {
  let floor = 0.01; // How loud the room itself is.
  let loud = 0;
  let spoke = false;
  let last = performance.now();
  return (level) => {
    floor += (level - floor) * (level < floor ? 0.3 : 0.004);
    const now = performance.now();
    if (level > Math.max(0.02, floor * 2.5)) {
      // A click or a knock is over at once. A voice is not.
      if (++loud >= 3) {
        spoke = true;
        last = now;
        voice();
      }
    } else loud = 0;
    if (now - last > (spoke ? PAUSE : WAIT)) quiet();
  };
}

/** Write down one thing the reader says. words is a promise of it, or of "" when they said nothing. stop() sends it now. */
export function dictate() {
  let stop;
  let spoke = false;
  const ended = new Promise((done) => { stop = done; });
  const words = (async () => {
    const finish = await record(stop, listener(() => { spoke = true; }, stop));
    tone("listening");
    await ended;
    const { recording, seconds, silent } = await finish();
    if (silent || !spoke || seconds < 0.4) return "";
    tone("heard");
    return (await hear(recording, seconds)).heard;
  })();
  return { words, stop };
}

/* --- Speaking to the book --- */

// Every Indian script keeps its ten digits in a row, from a place that ends in 6: ५ is 5.
const indianDigit = (digit) => (digit.charCodeAt(0) & 15) - 6;

const HELP = "With a screen reader, use the buttons at the bottom of the screen. Press Ask, speak, and stop when you have finished. "
  + "Without one, tap to play or pause. Tap twice to hear a sentence again. Swipe left for the next sentence, and right to go back. "
  + "Swipe up for the next paragraph, and down to go back. Swipe with two fingers to turn the page. "
  + "Hold and speak to ask me anything. You can say: where am I, explain this, what has happened so far, faster, "
  + "bookmark this, or go to page ten. Say test my memory, and I will ask you a question. Say leave to go back to the book.";
const SAY = "You can say: what does this mean, highlight this in pink, bookmark this line, add a note, translate this into Hindi, "
  + "what has happened so far, test my memory, go to page ten, or undo.";
const NOTHING = "I didn’t hear anything. Please try again.";
const FORGOT = /^\W*(?:i (?:forgot|forget|don['’]?t (?:know|remember))|no idea|(?:मैं )?भूल गय[ाी]|(?:मुझे )?याद नहीं|मी विसरल[ोे]|मला आठवत नाही)/iu; // No need to have this checked.
const KEYS = "Space plays and pauses. The left and right arrows move by sentence, and up and down by paragraph. N and P turn the page. "
  + "R repeats. W says where you are. X explains. S gives a short summary. C catches you up. Plus and minus change the speed. "
  + "T tests your memory. Hold V and speak to ask me anything, or press the Ask button and just speak. Escape leaves.";

/**
 * reader does the work on the book. Moves return false at either end. Those that answer return { text, language }.
 * Returns { open, close, isOpen, startTalking, stopTalking, talking }.
 */
export function createListening(reader) {
  const box = $("eyes");
  const big = $("eyes-big");
  const isOpen = () => box.open;
  let chat = null; // While the reader talks with the book by voice: { about }.
  let noting = false; // The next thing they say is their note.
  let asked = null; // The question they are answering: { question, answer, line, position, language }.
  let talk = {}; // How they speak now. auto: the book listens until they are quiet. spoke: a voice was heard.
  const english = "en-IN";

  let wasPlaying = false; // The story goes on after an answer, from the start of its sentence.
  let busy = 0; // Counts requests, so a late answer to an older one stays quiet.

  /** Give the reader a message, by voice in eyes-free mode and on the page elsewhere. */
  async function tell(text, language = english, brief = false, story = null) {
    if (chat) return tellInChat(text, language, brief);
    if (!isOpen()) return reader.show(text, language, brief);
    $("eyes-text").textContent = text;
    $("eyes-text").lang = language;
    return say(text, language, { clip: reader.clip, story });
  }

  /** Let go of the microphone, and send nothing. */
  function dropTalk() {
    recorder?.then((stop) => stop()).catch(() => {});
    recorder = asked = null;
  }
  function interrupt() {
    dropTalk();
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
    const tick = (isOpen() || chat) && setInterval(() => tone("thinking"), 1100);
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
    if (isOpen() || chat) state("Thinking");
    const { text, language } = await waitFor(question());
    if (mine !== busy) return;
    state();
    await tell(text, language, brief);
    if (chat) return chatOn(mine);
    if (!isOpen() && !brief) wasPlaying = false; // They are reading the answer now.
    goOn(mine);
  }
  /** Say something short, then go on. */
  const mention = (text) => answer(async () => ({ text, language: english }), true);

  function move(step) {
    endChat();
    dropTalk();
    hush();
    busy++;
    wasPlaying = false;
    if (step() === false) tone("edge");
  }

  const actions = {
    play: () => { endChat(); dropTalk(); hush(); busy++; wasPlaying = false; reader.play(); },
    pause: () => { endChat(); dropTalk(); wasPlaying = false; tone("done"); reader.pause(); },
    repeat: () => { endChat(); dropTalk(); hush(); busy++; wasPlaying = false; reader.play(); },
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
    simplify: () => answer(reader.simplify),
    translate: ({ into } = {}) => answer(() => reader.translate(into)),
    highlight: ({ pen } = {}) => { tone("done"); mention(reader.highlight(pen)); },
    unhighlight: () => { tone("done"); mention(reader.unhighlight()); },
    bookmark: () => { tone("done"); mention(reader.bookmark()); },
    unbookmark: () => { tone("done"); mention(reader.unbookmark()); },
    undo: () => { tone("done"); mention(reader.undo()); },
    note({ heard = "" } = {}) {
      // “Add a note: this is the turning point” holds the note itself. In other languages, or without one, ask for it.
      const words = heard.match(/^.*?\bnote\b(?: (?:here|down|on this line|to this line|that|saying|that says))*[\s:,.-]*(.*)$/i)?.[1] || "";
      if (words.trim().length > 2) return saveNote(words);
      noting = true;
      answer(async () => ({ text: chat ? "What should the note say?" : "What should the note say? Hold and speak.", language: english }), true);
    },
    remember: () => (isOpen() ? quiz() : reader.remember()),
    faster: () => mention(reader.speed(1)),
    slower: () => mention(reader.speed(-1)),
    help: () => (chat ? answer(async () => ({ text: SAY, language: english })) : isOpen() ? mention(matchMedia("(hover: hover)").matches ? KEYS : HELP) : reader.help()),
    leave: () => (chat ? endChat() : isOpen() ? close() : reader.leave()),
  };

  function saveNote(words) {
    noting = false;
    const text = words.trim();
    tone("done");
    mention(reader.note(text[0].toUpperCase() + text.slice(1)));
  }

  /* The rebound, without a screen: it asks, the reader answers aloud, and a forgotten line is read to them again. */

  async function quiz(hello = "") {
    const mine = interrupt();
    state("Thinking");
    const found = await waitFor(reader.question());
    if (mine !== busy) return;
    state();
    if (!found?.question) {
      await tell(found?.text || `${hello} There is not enough story yet to ask about. Listen a little first, then try again.`);
      return goOn(mine);
    }
    await tell(`${hello} Here is a question about what you have heard.`);
    if (mine === busy) await tell(found.question, found.language);
    if (mine === busy) await tell("Say your answer after the sound, or say: I forgot.");
    if (mine !== busy || !isOpen()) return;
    const going = wasPlaying;
    startTalking(false);
    wasPlaying = going;
    asked = found;
  }
  async function judge(found, reply) {
    const mine = interrupt();
    let result;
    if (reply && !FORGOT.test(reply)) {
      state("Thinking");
      ({ result } = await waitFor(reader.check(found, reply).catch(() => ({})))); // The line itself is still the best answer.
      if (mine !== busy) return;
      state();
    }
    if (result === "yes") {
      tone("done");
      await tell(`Yes, you remember it. ${wasPlaying ? "" : "Play when you want to go on."}`);
      return goOn(mine);
    }
    const start = { partly: "You have part of it.", not_yet: "Not quite." }[result] || (reply ? "That happens." : "I didn’t hear an answer.");
    await tell(`${start} The book remembers. Going back to page ${reader.pageOf(found.position)}.`);
    if (mine !== busy) return;
    const back = reader.turnBack(found.position);
    // Pressing play during the line goes on from there. Otherwise their own place comes back.
    await tell(found.line, reader.language(), false, () => reader.lineClip(found.position));
    if (mine !== busy) return;
    back();
    await tell(wasPlaying ? "Now back to your place." : "You are back at your own place. Play when you want to go on.");
    goOn(mine);
  }

  /** Do what was said. */
  async function obey({ heard, command, language, pen, into }, question) {
    if (question) {
      if (command === "leave") return close();
      return judge(question, heard);
    }
    if (noting) {
      noting = false;
      if (heard && command !== "leave" && command !== "undo") return saveNote(heard);
    }
    if (command === "question") return reader.ask && answer(() => reader.ask(heard, language || undefined));
    if (command === "go_to_page") {
      const number = Number(heard.match(/\p{Nd}+/u)?.[0].replace(/[^0-9]/g, indianDigit) ?? NaN);
      if (!number) return mention("Which page? Hold and say, for example: go to page twelve.");
      return reader.goToPage(number) ? mention(reader.where()) : mention(`There is no page ${number}. This book has ${reader.pages()} pages.`);
    }
    if (actions[command]) return actions[command]({ heard, pen, into });
    tone("sorry");
    mention(heard ? `I heard: ${heard.replace(/[.?!।]+$/, "")}. I am not sure what you want. Please say it another way.` : NOTHING);
  }

  let recorder = null; // A promise of stop(), while the reader is speaking.
  /** hands: the reader holds something while they speak. Without it, the book listens until they are quiet. */
  function startTalking(hands = true) {
    if (recorder) return;
    if (hands) endChat();
    interrupt();
    state("Listening");
    talk = { auto: !hands, spoke: false };
    const mine = recorder = record(() => stopTalking(), hands ? null : untilQuiet());
    mine.then(() => recorder === mine && tone("listening")).catch(() => {}); // stopTalking() reports it.
  }
  async function stopTalking() {
    if (!recorder) return;
    const mine = busy;
    const mic = recorder;
    const question = asked;
    const { auto, spoke } = talk;
    recorder = asked = null;
    let said;
    try {
      const { recording, seconds, silent } = await (await mic)();
      if (mine !== busy) return;
      if (chat && (silent || !spoke)) return endChat(true); // They had nothing more to say.
      if (question && (silent || !spoke)) return judge(question, "");
      tone("heard");
      if (seconds < 0.4 && !auto) {
        state();
        return mention("Hold while you speak, then let go.");
      }
      if (silent || (auto && !spoke)) {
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
      if (chat) return state("Paused"); // Listening again would fail again. The microphone button tries once more.
      return goOn(mine);
    }
    state();
    if (said.text) { // It went wrong, and this says how.
      await tell(said.text);
      if (chat) return state("Paused");
      return goOn(mine);
    }
    if (chat) {
      $("chat-heard").textContent = `“${said.heard}”`;
      $("chat-heard").lang = said.language || "";
      $("chat-text").textContent = "";
    }
    if (isOpen()) $("eyes-text").textContent = `“${said.heard}”`;
    obey(said, question);
  }

  /* Talking with the book: tap once, then speak. It answers and listens again, until the reader is quiet or closes it. */

  /** Watches the loudness, moves the bars, and stops the recording when the reader has finished. */
  function untilQuiet() {
    const mine = talk;
    const watch = listener(() => { mine.spoke = true; }, () => stopTalking());
    return (level) => {
      if (mine !== talk || !recorder) return;
      $("chat-bars").style.setProperty("--loud", Math.min(1, level * 3.2).toFixed(2));
      watch(level);
    };
  }

  function startChat() {
    if (isOpen()) return startTalking(false);
    if (chat && recorder) return stopTalking(); // Send it now.
    if (!chat) {
      reader.unlock();
      chat = {};
      wasPlaying = false;
      $("chat").hidden = false;
      $("chat-heard").textContent = "";
    }
    chat.about = reader.about(true);
    $("chat-text").textContent = chat.about ? `About: “${chat.about.length > 90 ? `${chat.about.slice(0, 90)}…` : chat.about}”` : "";
    $("chat-text").lang = "";
    startTalking(false);
  }
  /** After an answer: listen again, unless the story was being read. Then it goes on. */
  function chatOn(mine) {
    if (mine !== busy || !chat) return;
    if (wasPlaying && !noting) return endChat(true);
    reader.about(true);
    startTalking(false);
  }
  /** goingOn: read the story again if it was being read. */
  function endChat(goingOn = false) {
    if (!chat) return;
    chat = null;
    noting = false;
    hush();
    busy++;
    recorder?.then((stop) => stop()).catch(() => {});
    recorder = null;
    $("chat").hidden = true;
    reader.about(false);
    state();
    if (goingOn && wasPlaying) reader.play();
    wasPlaying = false;
  }
  async function tellInChat(text, language, brief) {
    const mine = chat;
    if (!text) return;
    $("chat-text").textContent = text;
    $("chat-text").lang = language;
    reader.announce(text);
    state("Speaking");
    // A short “Bookmarked” is not worth paying the storyteller for.
    if (brief && !deviceVoice(language)) await new Promise((done) => setTimeout(done, 1400));
    else await say(text, language, { clip: reader.clip });
    if (mine === chat && mine) state();
  }
  $("mic").addEventListener("click", startChat);
  $("chat-go").addEventListener("click", startChat);
  $("chat-close").addEventListener("click", () => endChat());

  /* The screen of eyes-free mode */

  let shownState = "";
  function state(name) {
    shownState = name || (reader.playing() ? "Playing" : "Paused");
    $("eyes-state").textContent = shownState;
    box.dataset.state = shownState.toLowerCase();
    $("chat").dataset.state = shownState.toLowerCase();
    $("chat-state").textContent = { Listening: "Listening…", Thinking: "Thinking…", Speaking: "" }[shownState] ?? (chat ? "Tap the microphone to speak" : "");
    $("chat-go").ariaLabel = recorder ? "Send what I said" : "Speak";
    $("mic").setAttribute("aria-pressed", Boolean(chat));
    $("eyes-ask").textContent = recorder ? "Stop and send" : "Ask";
    reader.talking?.(Boolean(recorder));
  }

  async function open() {
    if (isOpen()) return;
    endChat();
    const going = reader.playing();
    if (going) reader.pause();
    box.showModal();
    big.focus();
    state();
    const known = reader.known();
    const hello = known ? "Welcome back." : "Listen without looking.";
    const keys = matchMedia("(hover: hover)").matches;
    const how = known ? `${keys ? "Press Space" : "Tap"} to go on, or press Ask and speak.` : keys
      ? "Press Space to listen. Press the Ask button and speak to ask me anything. Press the question mark to hear every key."
      : "Tap to listen. Press Ask at the bottom and speak to ask me anything. Press Help to hear more.";
    if (!going && reader.due()) return quiz(hello);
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
    dropTalk();
    reader.closed();
  });

  const toggle = () => {
    dropTalk();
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
    if (fingers.size === 1) holding = setTimeout(() => startTalking(), 480);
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
    if (event.timeStamp - touched < 700) return;
    if (recorder) return talk.auto ? stopTalking() : undefined;
    reader.unlock();
    toggle();
  });
  big.addEventListener("contextmenu", (event) => event.preventDefault());

  $("eyes-ask").addEventListener("click", () => (recorder ? stopTalking() : startTalking(false))); // One press, then only the voice: a screen reader keeps holding for itself.
  $("eyes-keys").addEventListener("click", (event) => {
    const { does } = event.target.closest("button")?.dataset || {};
    if (does) actions[does]();
  });

  const SHORTCUTS = {
    arrowright: "next", arrowleft: "back", arrowdown: "down", arrowup: "up", n: "next_page", p: "previous_page",
    pagedown: "next_page", pageup: "previous_page", r: "repeat", w: "where", x: "explain", s: "summarise", c: "recap",
    h: "highlight", b: "bookmark", t: "remember", "+": "faster", "=": "faster", "-": "slower", "?": "help", e: "leave",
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
    if (event.key.toLowerCase() === "v" && !chat) stopTalking();
  });
  addEventListener("blur", () => recorder && !isOpen() && !chat && stopTalking());
  document.addEventListener("visibilitychange", () => { if (document.hidden) endChat(); });

  return {
    open, close, isOpen, startChat, endChat, chatting: () => Boolean(chat), startTalking: () => startTalking(), stopTalking, does: (name) => actions[name](),
    /** app.js says when the voice starts, stops or changes. */
    update: () => { if (!recorder && !chat && shownState !== "Thinking") state(); },
  };
}
