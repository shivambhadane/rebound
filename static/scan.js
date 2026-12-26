// Where the words are on a scanned page. Document AI gives each paragraph's box and its lines as printed.
// The ink in the picture gives the rest: where each line lies, and the gaps between its words.

const EDGE = 0.012; // Boxes can cut a little close.

/** How dark each row or column is, as a count of dark dots. */
function inkIn({ data, width }, [left, top, right, bottom], byRow) {
  // The paper is the lightest common shade, so grey and yellowed scans work too.
  const shades = [];
  for (let y = top; y < bottom; y += 3) for (let x = left; x < right; x += 3) shades.push(data[(y * width + x) * 4 + 1]);
  shades.sort((a, b) => a - b);
  const dark = Math.max(40, shades[Math.floor(shades.length * 0.8)] * 0.72);
  const counts = new Array(byRow ? bottom - top : right - left).fill(0);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) if (data[(y * width + x) * 4 + 1] < dark) counts[byRow ? y - top : x - left]++;
  }
  return counts;
}

/** Cut a box into this many lines, at the emptiest rows near where the cuts should be. */
function cutLines(image, [left, top, right, bottom], count) {
  const tall = (bottom - top) / count;
  const rows = inkIn(image, [left, top, right, bottom], true);
  const cuts = [top];
  for (let n = 1; n < count; n++) {
    const from = Math.round(n * tall - tall * 0.35);
    const to = Math.round(n * tall + tall * 0.35);
    let best = Math.round(n * tall);
    for (let y = from; y <= to; y++) {
      const nearer = Math.abs(y - n * tall) < Math.abs(best - n * tall);
      if (rows[y] < rows[best] || (rows[y] === rows[best] && nearer)) best = y;
    }
    cuts.push(top + best);
  }
  return cuts.map((from, n) => [from, cuts[n + 1] ?? bottom]);
}

/** Give each word of a line its own place, using the widest gaps in the ink. */
function cutWords(image, [left, top, right, bottom], words) {
  const columns = inkIn(image, [left, top, right, bottom], false);
  const first = columns.findIndex((dots) => dots > 1);
  const last = columns.findLastIndex((dots) => dots > 1);
  if (first < 0 || last <= first) return null;
  const gaps = [];
  for (let x = first; x <= last; x++) {
    if (columns[x] > 1) continue;
    const from = x;
    while (columns[x] <= 1) x++;
    gaps.push({ from, to: x });
  }
  const spaces = gaps.sort((a, b) => (b.to - b.from) - (a.to - a.from)).slice(0, words.length - 1).sort((a, b) => a.from - b.from);
  if (spaces.length < words.length - 1) return { x: left + first, w: last - first }; // The line as a whole.
  return words.map((text, n) => {
    const from = n ? spaces[n - 1].to : first;
    return { text, x: left + from, w: (spaces[n]?.from ?? last + 1) - from };
  });
}

/**
 * paragraphs: what the scan gave, with box and lines. sheet: the page drawn on paper. frame: { x, y, w, h }, where the
 * page is on that paper. Returns the same kind of list as the text of a PDF: { text, x, y, w, size }.
 */
export function lettersOfScan(paragraphs, sheet, frame) {
  const image = sheet.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, sheet.width, sheet.height);
  const inside = (value, most) => Math.max(0, Math.min(most, Math.round(value)));
  return paragraphs.filter(({ box, lines }) => box && lines?.length).flatMap(({ box, lines }) => {
    const [left, top, right, bottom] = [
      inside(frame.x + (box[0] - EDGE) * frame.w, sheet.width), inside(frame.y + box[1] * frame.h, sheet.height),
      inside(frame.x + (box[2] + EDGE) * frame.w, sheet.width), inside(frame.y + box[3] * frame.h, sheet.height),
    ];
    if (right - left < 4 || bottom - top < 4) return [];
    return cutLines(image, [left, top, right, bottom], lines.length).flatMap(([from, to], n) => {
      const words = lines[n].split(" ");
      const found = to - from > 2 && cutWords(image, [left, from, right, to], words);
      if (!found) return [];
      const place = { y: from + (to - from) * 0.76, size: (to - from) * 0.68 };
      return Array.isArray(found) ? found.map((word) => ({ ...word, ...place })) : [{ text: lines[n], ...found, ...place }];
    });
  });
}
