/** Text that has to fit the window of a person: a word or a value cut, prose wrapped on its spaces. */
import type { Inline, Value } from "./blocks.ts";
import { type Painter, type Pen, plain } from "./pen.ts";
import { cells, head, tail } from "./width.ts";

/** What a word that does not fit a line keeps at least. */
export const WORD_MIN = 8;
/** A text is shortened to this before something else gives way to it. */
export const TEXT_COMFORT = 14;
/** How much of a cut line is kept at its end: the end of a command tells which it is. */
const TAIL = 0.45;

/** A command or a path is cut in its middle, anything else at its end. */
export const middled = (value: Value) => value.t === "command" || value.t === "path";

export function cut(shown: string, room: number, middle: boolean, pen: Pen): string {
  if (cells(shown) <= room) return shown;
  const kept = Math.max(0, room - pen.dots.length);
  if (!middle) return head(shown, kept) + pen.dots;
  const end = Math.floor(kept * TAIL);
  return head(shown, kept - end) + pen.dots + tail(shown, end);
}

/** A word of prose, or a whole value: `shown` is the look of a value, none for prose. */
interface Word {
  text: string;
  shown: string | undefined;
}

/**
 * Greedy wrap on the spaces of the prose; a value stays in one piece. The first line starts at the cell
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
  for (const word of words) {
    // A word wider than a whole line is cut: no line is ever wider than the window.
    const whole = Math.max(WORD_MIN, pen.columns - (lines.length === 0 ? first : hang));
    if (cells(word.text.trimEnd()) > whole) {
      const original = parts.find(
        (part): part is Value => typeof part !== "string" && pen.written(part) === word.text,
      );
      const kept = cut(word.text.trimEnd(), whole, original ? middled(original) : false, pen);
      word.shown = original ? pen.piece({ t: "text", v: kept }, tone) : undefined;
      word.text = kept;
    }
    const long = cells(word.text.trimEnd());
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
