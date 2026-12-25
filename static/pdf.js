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

function toJpeg(canvas) {
  return new Promise((done, fail) =>
    canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("This page could not be drawn."))), "image/jpeg", 0.85));
}

async function openPhoto(file) {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("This photo could not be opened. Try another copy.");
  });
  return {
    pageCount: 1,
    async page() {
      return { kind: "scan" };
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
 * Returns { pageCount, page(number, language), picture(number) }.
 * Errors carry a message written for the reader.
 */
export async function openBook(file) {
  if (!file.size) throw new Error("This file is empty. Please choose another one.");
  if (file.size > MAX_BYTES) throw new Error("This file is larger than 100 MB. Please choose a smaller copy.");
  if (file.type.startsWith("image/")) return openPhoto(file);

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

  return {
    pageCount: document_.numPages,

    /** { kind: "text", blocks } or { kind: "scan" } */
    async page(number, language) {
      const page = await document_.getPage(number);
      const blocks = toBlocks((await page.getTextContent()).items, page.getViewport({ scale: 1 }).height);
      const text = blocks.map((block) => block.text).join(" ");
      if (!usableText(text, language)) return { kind: "scan" };
      // A scan with only a stamp or page number on top of it.
      if ((text.match(/\p{L}/gu) || []).length < MIN_LETTERS) {
        const { fnArray } = await page.getOperatorList();
        if (fnArray.includes(pdfjs.OPS.paintImageXObject)) return { kind: "scan" };
      }
      return { kind: "text", blocks };
    },

    async picture(number) {
      const page = await document_.getPage(number);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: PICTURE_SIDE / Math.max(size.width, size.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      return toJpeg(canvas);
    },
  };
}
