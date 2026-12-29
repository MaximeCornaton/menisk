/**
 * A bar cut into parts: its arithmetic in cells, tested without a terminal, and its lines for a person. A bar
 * shows shares of a memory, so it cannot lie about a small one: a part that holds some memory keeps at least
 * one cell, and the cells always add up to the width.
 */
import type { BarKey, Block } from "./blocks.ts";
import {
  INDENT,
  INDENT_TEXT,
  type Painter,
  type Pen,
  pad,
  plain,
  shownCells,
  TEXT_COMFORT,
} from "./pen.ts";
import { cut, middled } from "./wrap.ts";

type Bar = Extract<Block, { kind: "bar" }>;

/** A bar is never longer than this, and keeps the margin of the other blocks on both sides. */
const BAR_MAX = 60;
/** The colour of each job in a bar, in turn: they tell parts apart, and the glyphs do it without colour. */
const JOB_COLOURS = [35, 34, 95, 94] as const;
const SMALL_COLOUR = 36;
const GLYPHS = {
  unicode: { jobs: ["█", "▓"], small: "▒", free: "░" },
  ascii: { jobs: ["#", "="], small: "%", free: "." },
} as const;
/** The heads of the two number columns of the key of a bar, and the space between its columns. */
const KEY_HEADS = { reserved: "reserved", used: "in use" } as const;
const KEY_GAP = "   ";
/** What stands between a swatch of the key and its name, and the cells of both: a swatch is one glyph. */
const SWATCH_GAP = " ";
const SWATCH = 1 + SWATCH_GAP.length;
/** What a cut name of the key keeps at least. */
const NAME_MIN = 4;
/** A longer name is cut to this: a command line must not push the figures out of the key. */
const NAME_MAX = 40;

/** The cells of each part, in proportion to its memory, adding up to `width` when any part holds memory. */
export function cellsOf(sizes: readonly number[], width: number): number[] {
  const total = sizes.reduce((sum, size) => sum + Math.max(0, size), 0);
  if (total <= 0 || width <= 0) return sizes.map(() => 0);
  const exact = sizes.map((size) => (Math.max(0, size) / total) * width);
  const cells = exact.map((share, at) =>
    sizes[at] && sizes[at] > 0 ? Math.max(1, Math.floor(share)) : 0,
  );
  const byRemainder = (a: number, b: number) =>
    (exact[b] ?? 0) - (cells[b] ?? 0) - ((exact[a] ?? 0) - (cells[a] ?? 0));
  const held = cells.map((_, at) => at).filter((at) => (cells[at] ?? 0) > 0);
  for (let sum = cells.reduce((a, b) => a + b, 0); sum < width; sum++) {
    const [first] = [...held].sort(byRemainder);
    if (first !== undefined) cells[first] = (cells[first] ?? 0) + 1;
  }
  for (let sum = cells.reduce((a, b) => a + b, 0); sum > width; sum--) {
    const [widest] = held
      .filter((at) => (cells[at] ?? 0) > 1)
      .sort((a, b) => (cells[b] ?? 0) - (cells[a] ?? 0));
    if (widest === undefined) break;
    cells[widest] = (cells[widest] ?? 0) - 1;
  }
  return cells;
}

/** The lines of a bar, and the bar as the window holds it: the columns of its key that are drawn. */
export function barDrawing(bar: Bar, pen: Pen): { lines: string[]; drawn: Bar } {
  const written = bar.parts.map(({ key }) => key && writtenKey(key, pen));
  const columns = keyColumns(
    written.flatMap((one) => one ?? []),
    pen,
  );
  const keys = written.map((one) => one && columns.held(one));
  const drawn: Bar = {
    ...bar,
    parts: bar.parts.map((part, at) => ({ ...part, ...(keys[at] ? { key: keys[at].key } : {}) })),
  };
  const { parts, hidden } = drawn;
  const glyphs = pen.unicode ? GLYPHS.unicode : GLYPHS.ascii;
  const cellsOfParts = cellsOf(
    parts.map((part) => part.gb),
    Math.min(BAR_MAX, pen.columns - 2 * INDENT),
  );
  let jobs = 0;
  const lookOf = (look: Bar["parts"][number]["look"]) => {
    if (look === "free") return { glyph: glyphs.free, paint: pen.dim, tone: pen.dim };
    if (look === "small")
      return { glyph: glyphs.small, paint: pen.tint(SMALL_COLOUR), tone: plain };
    const job = jobs++;
    return {
      glyph: glyphs.jobs[job % glyphs.jobs.length] ?? glyphs.jobs[0],
      paint: pen.tint(JOB_COLOURS[job % JOB_COLOURS.length] ?? JOB_COLOURS[0]),
      tone: plain,
    };
  };
  const segments = parts.map((part, at) => ({
    ...lookOf(part.look),
    length: cellsOfParts[at] ?? 0,
    written: keys[at],
  }));
  const lines = [
    INDENT_TEXT + segments.map((one) => one.paint(one.glyph.repeat(one.length))).join(""),
    ...keyLines(
      segments.flatMap(({ written, ...look }) => (written ? [{ ...look, written }] : [])),
      columns,
      pen,
    ),
    ...(hidden > 0 ? [`${INDENT_TEXT}${pen.dim(`+${hidden} more`)}`] : []),
  ];
  return { lines, drawn };
}

/** A key of a bar and its figures as the terminal writes them, each empty when the key has none. */
interface WrittenKey {
  key: BarKey;
  name: string;
  reserved: string;
  used: string;
  of: string;
}

const writtenKey = (key: BarKey, pen: Pen): WrittenKey => ({
  key,
  name: cut(pen.written(key.name), NAME_MAX, middled(key.name), pen.dots),
  reserved: pen.written(key.reserved),
  used: key.used ? pen.written(key.used) : "",
  of: key.of ? `of ${pen.written(key.of)}` : "",
});

/** A named part: its swatch is the glyph of its segment. */
interface Named {
  written: WrittenKey;
  glyph: string;
  paint: Painter;
  tone: Painter;
}

/** Which columns of the key the window holds, how wide each is, and a key with those columns only. */
function keyColumns(keys: readonly WrittenKey[], pen: Pen) {
  const widest = (column: "reserved" | "used" | "of") => keys.map((one) => shownCells(one[column]));
  const reservedWidth = Math.max(shownCells(KEY_HEADS.reserved), ...widest("reserved"));
  const usedWidth = Math.max(shownCells(KEY_HEADS.used), ...widest("used"));
  const ofWidth = Math.max(0, ...widest("of"));
  // A narrow window drops what explains least, in turn: the share a part belongs to, then the use, and only
  // then cuts the names.
  const swatch = INDENT + SWATCH;
  const longest = Math.max(0, ...keys.map(({ name }) => shownCells(name)));
  // A command can be cut and still be told: it never costs a column. A name of a kind is kept whole before that.
  const owed = Math.max(
    0,
    ...keys.map(({ key, name }) =>
      middled(key.name) ? Math.min(TEXT_COMFORT, shownCells(name)) : shownCells(name),
    ),
  );
  const after = (used: boolean, of: boolean) =>
    KEY_GAP.length +
    reservedWidth +
    (used ? KEY_GAP.length + usedWidth : 0) +
    (of ? KEY_GAP.length + ofWidth : 0);
  const fits = (used: boolean, of: boolean) => swatch + owed + after(used, of) <= pen.columns;
  const showOf = ofWidth > 0 && fits(true, true);
  const showUsed = showOf || fits(true, false);
  const names = Math.min(
    longest,
    Math.max(NAME_MIN, pen.columns - swatch - after(showUsed, showOf)),
  );
  const held = ({ key: { name, reserved, used, of }, ...written }: WrittenKey): WrittenKey => ({
    ...written,
    key: {
      name,
      reserved,
      ...(showUsed && used ? { used } : {}),
      ...(showOf && of ? { of } : {}),
    },
  });
  return { held, names, reservedWidth, usedWidth, showUsed };
}

/** The key: a blank line, the heads, and one line for each named part, in the columns reserved and in use. */
function keyLines(
  named: readonly Named[],
  { names, reservedWidth, usedWidth, showUsed }: ReturnType<typeof keyColumns>,
  pen: Pen,
): string[] {
  if (named.length === 0) return [];
  const heads =
    " ".repeat(SWATCH + names) +
    KEY_GAP +
    pad(KEY_HEADS.reserved, reservedWidth, true) +
    (showUsed ? KEY_GAP + pad(KEY_HEADS.used, usedWidth, true) : "");
  return [
    "",
    INDENT_TEXT + pen.dim(heads),
    ...named.map(
      ({ written: { key, name, reserved, used, of }, glyph, paint, tone }) =>
        INDENT_TEXT +
        paint(glyph) +
        SWATCH_GAP +
        paint(pad(cut(name, names, middled(key.name), pen.dots), names, false)) +
        KEY_GAP +
        tone(pad(reserved, reservedWidth, true)) +
        (key.used ? KEY_GAP + pad(used, usedWidth, true) : "") +
        (key.of
          ? KEY_GAP + (key.used ? "" : " ".repeat(usedWidth + KEY_GAP.length)) + pen.dim(of)
          : ""),
    ),
  ];
}
