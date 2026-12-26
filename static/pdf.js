// Open a PDF or photo on the reader's device. Text pages cost nothing;
// only pages without usable text are drawn as pictures to be scanned.
import * as pdfjs from "./vendor/pdfjs/pdf.min.mjs";

const VENDOR = new URL("./vendor/pdfjs/", import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = `${VENDOR}pdf.worker.min.mjs`;

const MAX_BYTES = 100 * 1024 * 1024;
const PICTURE_SIDE = 1600;
// Below this share of letters in the chosen script, the text is nonsense,
// as with old Hindi and Marathi fonts. Tune with real files.
const MIN_SCRIPT_SHARE = 0.6;
const MIN_LETTERS = 20;
// Above this share of damaged characters, the text cannot be trusted.
const MAX_DAMAGE = 0.01;
// Characters a font could not name, and vowel signs with no letter before them.
const DAMAGE = /[\u0000-\u0008\uE000-\uF8FF\uFFFD]|(?<=^|\s)\p{M}/gu;
const SCRIPTS = {
  "mr-IN": /\p{Script=Devanagari}/u,
  "hi-IN": /\p{Script=Devanagari}/u,
  "en-IN": /\p{Script=Latin}/u,
  "bn-IN": /\p{Script=Bengali}/u,
  "gu-IN": /\p{Script=Gujarati}/u,
  "kn-IN": /\p{Script=Kannada}/u,
  "ml-IN": /\p{Script=Malayalam}/u,
  "od-IN": /\p{Script=Oriya}/u,
  "pa-IN": /\p{Script=Gurmukhi}/u,
  "ta-IN": /\p{Script=Tamil}/u,
  "te-IN": /\p{Script=Telugu}/u,
};
const NAMES = {
  "hi-IN": "Hindi or Marathi", "bn-IN": "Bengali", "gu-IN": "Gujarati", "kn-IN": "Kannada", "ml-IN": "Malayalam",
  "od-IN": "Odia", "pa-IN": "Punjabi", "ta-IN": "Tamil", "te-IN": "Telugu",
};

/** Group PDF.js text items into paragraphs, keeping the order the PDF gives them. */
export function toBlocks(items, pageHeight = 0) {
  const lines = [];
  for (const item of items) {
    if (!item.str?.trim()) {
      if (lines.length && item.str) lines.at(-1).space = true;
      continue;
    }
    const x = item.transform[4];
    const y = item.transform[5];
    const size = Math.hypot(item.transform[2], item.transform[3]) || item.height || 1;
    const line = lines.at(-1);
    if (line && Math.abs(line.y - y) < Math.max(line.size, size) * 0.5) {
      const gap = x - line.end > size * 0.15;
      line.text += (line.space || gap ? " " : "") + item.str;
      line.end = x + item.width;
      line.size = Math.max(line.size, size);
      line.space = false;
    } else {
      lines.push({ text: item.str, x, y, end: x + item.width, size, space: false });
    }
  }
  if (!lines.length) return [];

  // The body size is the size most of the letters are set in.
  const bySize = new Map();
  for (const line of lines) {
    const size = Math.round(line.size);
    bySize.set(size, (bySize.get(size) || 0) + line.text.length);
  }
  const body = [...bySize].sort((a, b) => b[1] - a[1])[0][0];
  const gaps = lines.slice(1).map((line, i) => lines[i].y - line.y).filter((gap) => gap > 0).sort((a, b) => a - b);
  const spacing = gaps[Math.floor(gaps.length / 2)] || body * 1.2;

  const blocks = [];
  let previous = null;
  for (const line of lines) {
    const big = line.size > body * 1.2;
    const starts =
      !previous ||
      big !== (previous.size > body * 1.2) ||
      line.size < body * 0.85 !== previous.size < body * 0.85 ||
      previous.y - line.y > spacing * 1.4 || // A blank space.
      line.y - previous.y > line.size || // Jumped up: a new column.
      line.x - previous.x > body; // Indented first line.
    if (starts) blocks.push({ layout_tag: big ? "headline" : "paragraph", text: line.text });
    else blocks.at(-1).text += `\n${line.text}`;
    const block = blocks.at(-1);
    block.small = (block.small ?? true) && line.size < body * 0.85;
    block.top = Math.max(block.top ?? line.y, line.y);
    previous = line;
  }
  // Small print at the foot of the page, or below all the body text, is a footnote.
  const floor = Math.min(...blocks.filter((block) => !block.small).map((block) => block.top));
  return blocks.map(({ layout_tag, text, small, top }) => ({
    layout_tag: small && (top < floor || top < pageHeight * 0.2) ? "footnote" : layout_tag,
    text,
  }));
}

/** Can this text be used as it is, or must the page be scanned? */
export function usableText(text, language) {
  const letters = text.match(/\p{L}/gu) || [];
  const own = letters.filter((letter) => SCRIPTS[language].test(letter)).length;
  const damaged = text.match(DAMAGE)?.length || 0;
  return letters.length > 0 && own / letters.length >= MIN_SCRIPT_SHARE && damaged / letters.length <= MAX_DAMAGE;
}

/** Real text in another language than the one chosen, or "" if it matches or cannot be told. */
export function otherLanguage(text, language) {
  const letters = text.match(/\p{L}/gu) || [];
  for (const [other, name] of Object.entries(NAMES)) {
    if (SCRIPTS[other].source === SCRIPTS[language].source) continue;
    if (letters.filter((letter) => SCRIPTS[other].test(letter)).length > letters.length * MIN_SCRIPT_SHARE) return name;
  }
  if (language === "en-IN") return "";
  // Old Indian fonts store Latin letters too, but never everyday English words.
  const words = text.toLowerCase().match(/[a-z]+/g) || [];
  const common = words.filter((word) => ["the", "and", "of", "to", "in", "is", "was"].includes(word)).length;
  return words.length >= 20 && common / words.length > 0.08 ? "English" : "";
}

/** Is there nothing on this page? Then there is no reason to pay for reading it. */
function isBlank(canvas) {
  const small = document.createElement("canvas");
  const side = 200;
  small.width = small.height = side;
  const brush = small.getContext("2d", { willReadFrequently: true });
  brush.fillStyle = "#fff";
  brush.fillRect(0, 0, side, side);
  // The outer edge is left out: scans often have a dark border there.
  const { width, height } = canvas;
  brush.drawImage(canvas, width * 0.04, height * 0.04, width * 0.92, height * 0.92, 0, 0, side, side);
  const { data } = brush.getImageData(0, 0, side, side);
  let low = 255;
  let high = 0;
  for (let i = 1; i < data.length; i += 4) {
    low = Math.min(low, data[i]);
    high = Math.max(high, data[i]);
  }
  return high - low < 16;
}

function toJpeg(canvas) {
  return new Promise((done, fail) =>
    canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("This page could not be drawn."))), "image/jpeg", 0.85));
}

/** White paper of one size, and where a page of another size goes on it: whole, in the middle, never stretched. */
function blankSheet(width, height, wide, tall) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const brush = canvas.getContext("2d");
  brush.fillStyle = "#fff";
  brush.fillRect(0, 0, width, height);
  return { canvas, brush, ...fit(width, height, wide, tall) };
}
function fit(width, height, wide, tall) {
  const scale = Math.min(width / wide, height / tall);
  return { scale, x: (width - wide * scale) / 2, y: (height - tall * scale) / 2 };
}

/** Where a page lies on the paper. */
function framed(width, height, wide, tall) {
  const { x, y, scale } = fit(width, height, wide, tall);
  return { x, y, w: wide * scale, h: tall * scale };
}

async function openPhoto(file) {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("This photo could not be opened. Try another copy.");
  });
  return {
    pageCount: 1,
    title: "",
    shape: async () => image.height / image.width,
    async sheet(number, width, height) {
      const { canvas, brush, x, y, scale } = blankSheet(width, height, image.width, image.height);
      brush.drawImage(image, x, y, image.width * scale, image.height * scale);
      return canvas;
    },
    letters: async () => [],
    async frame(number, width, height) {
      return framed(width, height, image.width, image.height);
    },
    chapters: async () => [],
    async page() {
      return { kind: "scan", empty: true };
    },
    async isBlank() {
      return false;
    },
    async picture() {
      const scale = Math.min(1, PICTURE_SIDE / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      return toJpeg(canvas);
    },
  };
}

/**
 * Returns { pageCount, title, page(number, language), isBlank(number), picture(number),
 *   shape(), sheet(number, width, height), letters(number, width, height), frame(number, width, height), chapters() }.
 * Errors carry a message written for the reader.
 */
export async function openBook(file) {
  if (!file.size) throw new Error("This file is empty. Please choose another one.");
  if (file.size > MAX_BYTES) throw new Error("This file is larger than 100 MB. Please choose a smaller copy.");
  // Trust the contents, not the file name.
  const start = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const starts = (...bytes) => bytes.every((byte, i) => start[i] === byte);
  if (starts(0xff, 0xd8, 0xff) || starts(0x89, 0x50, 0x4e, 0x47)) return openPhoto(file);
  if (!String.fromCharCode(...start).includes("%PDF-")) {
    throw new Error("Rebound can read PDF, JPG and PNG files. Please choose one of those.");
  }

  let document_;
  try {
    document_ = await pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      cMapUrl: `${VENDOR}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${VENDOR}standard_fonts/`,
      wasmUrl: `${VENDOR}wasm/`,
    }).promise;
  } catch (error) {
    throw new Error(error.name === "PasswordException"
      ? "This PDF is locked with a password. Save an unlocked copy and try that."
      : "This PDF could not be opened. It may be damaged. Try another copy.");
  }

  async function draw(number, side) {
    const page = await document_.getPage(number);
    const size = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: side / Math.max(size.width, size.height) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    await page.render({ canvas, viewport }).promise;
    page.cleanup();
    return canvas;
  }

  const { info } = await document_.getMetadata().catch(() => ({}));
  return {
    pageCount: document_.numPages,
    title: typeof info?.Title === "string" ? info.Title.trim() : "",

    /**
     * { kind: "text", blocks } or { kind: "scan", empty, other }. empty: a picture, or nothing at all.
     * other: the text is fine, but in this language instead.
     */
    async page(number, language) {
      const page = await document_.getPage(number);
      const blocks = toBlocks((await page.getTextContent()).items, page.getViewport({ scale: 1 }).height);
      const text = blocks.map((block) => block.text).join(" ");
      const letters = (text.match(/\p{L}/gu) || []).length;
      if (!usableText(text, language)) return { kind: "scan", empty: !letters, other: otherLanguage(text, language) };
      // A scan with only a stamp or page number on top of it.
      if (letters < MIN_LETTERS) {
        const { fnArray } = await page.getOperatorList();
        if (fnArray.includes(pdfjs.OPS.paintImageXObject)) return { kind: "scan", empty: true };
      }
      return { kind: "text", blocks };
    },

    /** Height for a width of 1, from a page in the middle: covers are often another size. */
    async shape() {
      const page = await document_.getPage(Math.ceil(document_.numPages / 2));
      const { width, height } = page.getViewport({ scale: 1 });
      return height / width;
    },

    /** The page itself, exactly as the PDF draws it, on paper of this many pixels. */
    async sheet(number, width, height) {
      const page = await document_.getPage(number);
      const size = page.getViewport({ scale: 1 });
      const { canvas, x, y, scale } = blankSheet(width, height, size.width, size.height);
      await page.render({ canvas, viewport: page.getViewport({ scale, offsetX: x, offsetY: y }) }).promise;
      page.cleanup();
      return canvas;
    },

    /** Where its text is on that paper: { text, x, y, w, size }, y being the foot of the letters. */
    async letters(number, width, height) {
      const page = await document_.getPage(number);
      const size = page.getViewport({ scale: 1 });
      const { x, y, scale } = fit(width, height, size.width, size.height);
      const { transform } = page.getViewport({ scale, offsetX: x, offsetY: y });
      return (await page.getTextContent()).items.flatMap((item) => {
        if (!item.str) return [];
        const [a, b, c, d, left, foot] = pdfjs.Util.transform(transform, item.transform);
        if (Math.abs(b) > Math.abs(a)) return []; // Text up the side of the page.
        return [{ text: item.str, x: left, y: foot, w: item.width * scale, size: Math.hypot(c, d) }];
      });
    },

    async frame(number, width, height) {
      const size = (await document_.getPage(number)).getViewport({ scale: 1 });
      return framed(width, height, size.width, size.height);
    },

    /** The chapters the PDF itself lists: { title, page }, page being counted from 1. */
    async chapters() {
      const list = await document_.getOutline().catch(() => null);
      const found = await Promise.all((list || []).slice(0, 300).map(async ({ title, dest }) => {
        try {
          const to = typeof dest === "string" ? await document_.getDestination(dest) : dest;
          const at = Number.isInteger(to[0]) ? to[0] : await document_.getPageIndex(to[0]);
          return { title: title.replace(/\s+/g, " ").trim(), page: at + 1 };
        } catch {
          return null; // It leads nowhere.
        }
      }));
      return found.filter((chapter) => chapter?.title);
    },

    async isBlank(number) {
      return isBlank(await draw(number, 400));
    },

    async picture(number) {
      return toJpeg(await draw(number, PICTURE_SIDE));
    },
  };
}
