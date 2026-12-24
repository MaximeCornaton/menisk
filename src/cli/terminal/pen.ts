/**
 * What the renderer for a person draws with, made once from the context: the colours, the signs, a value in
 * its own look, the margins and the other measures its blocks share, and the padding of painted text.
 */
import type { Inline, Mark, Value } from "./blocks.ts";
import { type Context, inline, text } from "./values.ts";
import { cells } from "./width.ts";

const ESCAPE = String.fromCharCode(27);
const CSI = `${ESCAPE}[`;
const ANSI = new RegExp(`${ESCAPE}\\[[0-9;]*m`, "g");
const BOLD_ON = 1;
const DIM_ON = 2;
const WEIGHT_OFF = 22;
const RED = 31;
const GREEN = 32;
const YELLOW = 33;
const COLOUR_OFF = 39;

/** The margin of what stands under a title, and the space between two columns. */
export const INDENT = 2;
export const GAP = 2;
export const INDENT_TEXT = " ".repeat(INDENT);
export const GAP_TEXT = " ".repeat(GAP);
/** A text is shortened to this before something else gives way to it. */
export const TEXT_COMFORT = 14;

export type Painter = (shown: string) => string;
/** The look of what has none. */
export const plain: Painter = (shown) => shown;

/** The cells a painted text takes on the screen: its escapes take none. */
export const shownCells = (shown: string): number => cells(shown.replaceAll(ANSI, ""));

export function pad(shown: string, room: number, right: boolean): string {
  const gap = " ".repeat(Math.max(0, room - shownCells(shown)));
  return right ? gap + shown : shown + gap;
}

/** A session the agent gave no name: it is told by its process, which is secondary. */
export const unnamed = (value: Value): boolean => value.t === "session" && !value.name;

export function penOf(context: Context) {
  const paint = (on: number, off: number): Painter =>
    context.color ? (shown) => `${CSI}${on}m${shown}${CSI}${off}m` : plain;
  const tint = (colour: number) => paint(colour, COLOUR_OFF);
  const bold = paint(BOLD_ON, WEIGHT_OFF);
  const dim = paint(DIM_ON, WEIGHT_OFF);
  const good = tint(GREEN);
  const warn = tint(YELLOW);

  const signCells = context.unicode ? 1 : 2;
  /** What each mark is told by, with and without the letters to draw it, and its colour. */
  const signs: Record<Mark, { drawn: string; ascii: string; tone: Painter }> = {
    passed: { drawn: "✓", ascii: "ok", tone: good },
    failed: { drawn: "✗", ascii: "x", tone: tint(RED) },
    running: { drawn: "●", ascii: "*", tone: good },
    waiting: { drawn: "○", ascii: "o", tone: plain },
    you: { drawn: "!", ascii: "!!", tone: warn },
    more: { drawn: "", ascii: "", tone: plain },
  };
  const written = (value: Value) => text(value, "person", context);
  const look = (value: Value, shown: string): string => {
    if (value.t === "name") return bold(shown);
    if (value.t === "none" || (value.t === "size" && value.expected)) return dim(shown);
    if (unnamed(value)) return dim(shown);
    if (value.t === "state" && value.is === "running") return good(shown);
    return shown;
  };

  return {
    columns: context.columns,
    unicode: context.unicode,
    dots: context.unicode ? "…" : "...",
    bold,
    dim,
    good,
    warn,
    tint,
    /** The cells every sign takes. */
    signCells,
    sign: (mark: Mark): string => {
      const { drawn, ascii, tone } = signs[mark];
      return tone(pad(context.unicode ? drawn : ascii, signCells, false));
    },
    written,
    look,
    /** A value in its own look; the tone of the line it is in goes around it. */
    piece: (value: Value, tone: Painter = plain) => tone(look(value, written(value))),
    /** Prose and its values as written, with no look. */
    prose: (parts: Inline) => inline(parts, "person", context),
  };
}

export type Pen = ReturnType<typeof penOf>;
