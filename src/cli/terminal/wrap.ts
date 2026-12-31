/** Text that has to fit a width: a word or a value cut, and, for the window of a person, prose wrapped. */
import type { Inline, Value } from "./blocks.ts";
import { type Painter, type Pen, plain } from "./pen.ts";
import { cells, head, tail } from "./width.ts";

/** What a word that does not fit a line keeps at least. */
export const WORD_MIN = 8;
/** How much of a cut line is kept at its end: the end of a command tells which it is. */
const TAIL = 0.45;
/** The code units of the widest grapheme a cut keeps whole: a family of emoji with its skin tones takes 25. */
export const CLUSTER_MAX = 32;

/** A command or a path is cut in its middle, anything else at its end. */
export const middled = (value: Value) => value.t === "command" || value.t === "path";

export function cut(shown: string, room: number, middle: boolean, dots: string): string {
  // No more than this of either end is ever segmented, however long the text: more does not hold in the room.
  const reach = (room + 1) * CLUSTER_MAX;
  if (shown.length <= reach && cells(shown) <= room) return shown;
  const kept = Math.max(0, room - dots.length);
  const start = shown.slice(0, reach);
  if (!middle) return head(start, kept) + dots;
  const end = Math.floor(kept * TAIL);
  return head(start, kept - end) + dots + tail(shown.slice(-reach), end);
}

/** A word of prose that holds a link is never cut, as what is left would lead nowhere: the terminal breaks it. */
const holdsLink = (word: Word) => word.shown === undefined && word.text.includes("://");

/** A word of prose, or a whole value: `shown` is the look of a value, none for prose. */
interface Word {
  text: string;
  shown: string | undefined;
}

/** The cells of `words[from]` with all that follows it with no space between: what no line should part. */
function unitCells(words: readonly Word[], from: number): number {
  let unit = "";
  for (let at = from; at < words.length; at++) {
    const text = words[at]?.text ?? "";
    if (at > from && (unit.endsWith(" ") || text.startsWith(" "))) break;
    unit += text;
  }
  return cells(unit.trimEnd());
}

/**
 * Greedy wrap on the spaces of the prose; a value stays in one piece, and so does what has no space within:
 * a value and the mark that follows it, unless no line can hold both. The first line starts at the cell
 * `first`, the others at `hang`. The tone of a line paints its prose in one stretch, so a line costs a few
 * escape sequences and not one for each word.
 */
export function wrap(
  parts: Inline,
  first: number,
  hang: number,
  pen: Pen,
  tone: Painter = plain,
): string[] {
  const words = parts.flatMap((part): Word[] =>
    typeof part === "string"
      ? part.split(/(?<= )/).map((text) => ({ text, shown: undefined }))
      : [{ text: pen.written(part), shown: pen.piece(part, tone) }],
  );
  const lines: Word[][] = [];
  let line: Word[] = [];
  let used = 0;
  let room = Math.max(WORD_MIN, pen.columns - first);
  for (const [at, word] of words.entries()) {
    // A word wider than a whole line is cut: no line is wider than the window, but that of a link.
    const whole = Math.max(WORD_MIN, pen.columns - (lines.length === 0 ? first : hang));
    if (cells(word.text.trimEnd()) > whole && !holdsLink(word)) {
      const original = parts.find(
        (part): part is Value => typeof part !== "string" && pen.written(part) === word.text,
      );
      const kept = cut(word.text.trimEnd(), whole, original ? middled(original) : false, pen.dots);
      word.shown = original ? pen.piece({ t: "text", v: kept }, tone) : undefined;
      word.text = kept;
    }
    const before = words[at - 1]?.text;
    const parted = before?.endsWith(" ") || word.text.startsWith(" ");
    // Within a unit, the line is left only when the unit is wider than it.
    const long = parted ? unitCells(words, at) : cells(word.text.trimEnd());
    if (line.length > 0 && used + long > room) {
      lines.push(line);
      line = [];
      used = 0;
      room = Math.max(WORD_MIN, pen.columns - hang);
    }
    if (line.length === 0 && word.shown === undefined) word.text = word.text.trimStart();
    line.push(word);
    used += cells(word.text);
  }
  lines.push(line);
  return lines.map((one) => painted(one, tone));
}

function painted(line: readonly Word[], tone: Painter): string {
  const out: string[] = [];
  let prose = "";
  const flush = () => {
    if (prose) out.push(tone(prose));
    prose = "";
  };
  line.forEach((word, at) => {
    const last = at === line.length - 1;
    if (word.shown === undefined) prose += last ? word.text.trimEnd() : word.text;
    else {
      flush();
      out.push(word.shown);
    }
  });
  flush();
  return out.join("");
}
