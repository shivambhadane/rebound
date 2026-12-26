// Find the words of a book on the picture of a page. The voice, help and highlights know sentences;
// the PDF knows where its letters are drawn. Matching the two lets the reader tap the real page.

const plain = (text) => text.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Where a letter is in a word that also has marks and commas. */
function indexOfLetter(word, wanted) {
  let count = 0;
  for (let at = 0; at < word.length; at++) {
    if (count >= wanted) return at;
    count += plain(word[at]).length;
  }
  return word.length;
}

/** Every letter drawn on the page, in order: { text, spots: [{ x, w, y, size }] }, one spot for each letter. */
function spell(runs, measure) {
  const spots = [];
  let text = "";
  let line = null;
  for (const { text: run, x, y, w, size } of runs) {
    if (!run.trim()) continue;
    // Raised and lowered letters belong to the line they are on.
    if (!line || Math.abs(line.y - y) > Math.max(line.size, size) * 0.5) line = { y, size };
    line.size = Math.max(line.size, size);
    const whole = measure(run) || 1;
    let before = 0;
    let upTo = "";
    for (const letter of run) {
      upTo += letter;
      const after = measure(upTo);
      const spot = { x: x + (before / whole) * w, w: ((after - before) / whole) * w, line };
      for (const unit of plain(letter).split("")) {
        text += unit;
        spots.push(spot);
      }
      before = after;
    }
  }
  return { text, spots };
}

/**
 * runs: the page's pieces of text, { text, x, y, w, size }, y being the foot of the letters.
 * parts: the sentences on it, in order, { i, text, from, to }, where from and to cut out what is on this page.
 * Returns words: { i, text, start, x, y, w, fs }. A word that is not found is left out.
 */
export function findWords(runs, parts, measure = (text) => text.length) {
  const page = spell(runs, measure);
  const words = [];
  let reached = 0;
  for (const { i, text, from = 0, to = text.length } of parts) {
    const pieces = [...text.slice(from, to).matchAll(/\S+/g)].map((found) => ({ text: found[0], start: from + found.index, letters: plain(found[0]) }));
    const whole = pieces.map(({ letters }) => letters).join("");
    if (!whole) continue;
    let at = page.text.indexOf(whole, reached);
    if (at < 0) at = page.text.indexOf(whole);
    const found = at >= 0;
    let next = found ? at : reached;
    for (const piece of pieces) {
      if (!piece.letters) continue;
      if (!found) {
        // The text was tidied somewhere in this sentence, so look for each word close by.
        const near = page.text.indexOf(piece.letters, next);
        if (near < 0 || near - next > 60 + whole.length) continue;
        next = near;
      }
      const spots = page.spots.slice(next, next + piece.letters.length);
      next += piece.letters.length;
      // A word broken over two lines is two pieces.
      for (let a = 0; a < spots.length; ) {
        let b = a;
        while (b < spots.length && spots[b].line === spots[a].line) b++;
        const cut = (letter) => (letter === 0 ? 0 : letter === spots.length ? piece.text.length : indexOfLetter(piece.text, letter));
        const [first, last] = [spots[a], spots[b - 1]];
        words.push({
          i, text: piece.text.slice(cut(a), cut(b)), start: piece.start + cut(a),
          x: first.x, w: last.x + last.w - first.x, y: first.line.y, fs: first.line.size,
        });
        a = b;
      }
    }
    if (next > reached) reached = next;
  }
  return words;
}
