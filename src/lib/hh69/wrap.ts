/**
 * Line wrapping for text drawn on a canvas (the booking image). Thai has no spaces between words,
 * so lines break at word boundaries from Intl.Segmenter; without it (old browsers) they break
 * between characters, never between a consonant and its vowel or tone marks. Words joined with a
 * no-break space (HH69_NBSP) stay together.
 */

/** Thai marks that sit above or below the previous character and must stay with it (U+0E31, U+0E34–U+0E3A, U+0E47–U+0E4E). */
const THAI_MARKS = "ัิ-ฺ็-๎";
const CLUSTERS = new RegExp(`\\s+|[^\\s][${THAI_MARKS}]*`, "g");

type Measure = (text: string) => number;

/** Join words with this to keep them on one line, e.g. each date "17 ธ.ค. 69". */
export const HH69_NBSP = "\u00A0";

function clusters(text: string) {
  return text.match(CLUSTERS) ?? [];
}

function segment(text: string): string[] {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    return Array.from(new Intl.Segmenter("th", { granularity: "word" }).segment(text), (part) => part.segment);
  }
  return clusters(text);
}

/** Pieces a line may break between: spaces, Thai words, and runs joined by a no-break space kept whole. */
function words(text: string): string[] {
  return text
    .split(/( +)/)
    .filter(Boolean)
    .flatMap((token) => (token.startsWith(" ") || token.includes(HH69_NBSP) ? [token] : segment(token)));
}

/** Lines of `text` that each fit in `maxWidth` by `measure`; "\n" starts a new line. */
export function hh69WrapText(text: string, maxWidth: number, measure: Measure): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    const push = (piece: string) => {
      if (!line && !piece.trim()) return; // no line starts with a space
      if (measure(line + piece) <= maxWidth || !line) {
        line += piece;
        return;
      }
      lines.push(line.trimEnd());
      line = piece.trimStart();
    };
    for (const word of words(paragraph)) {
      if (measure(word) > maxWidth) {
        // A word wider than the line (a long code or URL): break it between characters.
        for (const piece of clusters(word)) push(piece);
      } else {
        push(word);
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}
