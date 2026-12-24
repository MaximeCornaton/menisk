/**
 * A bar cut into parts: its arithmetic in cells, tested without a terminal, and its lines for a person. A bar
 * shows shares of a memory, so it cannot lie about a small one: a part that holds some memory keeps at least
 * one cell, and the cells always add up to the width.
 */
import type { Block } from "./blocks.ts";
import { INDENT, INDENT_TEXT, type Painter, type Pen, pad, plain, shownCells } from "./pen.ts";
import { cut } from "./wrap.ts";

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

export function barLines({ parts, hidden }: Bar, pen: Pen): string[] {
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
    key: part.key,
  }));
  return [
    INDENT_TEXT + segments.map((one) => one.paint(one.glyph.repeat(one.length))).join(""),
    ...keyLines(
      segments.flatMap(({ key, ...look }) => (key ? [{ ...look, key }] : [])),
      pen,
    ),
    ...(hidden > 0 ? [`${INDENT_TEXT}${pen.dim(`+${hidden} more`)}`] : []),
  ];
}

/** A named part: its swatch is the glyph of its segment. */
interface Named {
  key: NonNullable<Bar["parts"][number]["key"]>;
  glyph: string;
  paint: Painter;
  tone: Painter;
}

/** The key: a blank line, the heads, and one line for each named part, in the columns reserved and in use. */
function keyLines(named: readonly Named[], pen: Pen): string[] {
  if (named.length === 0) return [];
  const reserved = named.map(({ key }) => pen.written(key.reserved));
  const used = named.map(({ key }) => (key.used ? pen.written(key.used) : ""));
  const ofs = named.map(({ key }) => (key.of ? `of ${pen.written(key.of)}` : ""));
  const reservedWidth = Math.max(shownCells(KEY_HEADS.reserved), ...reserved.map(shownCells));
  const usedWidth = Math.max(shownCells(KEY_HEADS.used), ...used.map(shownCells));
  const ofWidth = Math.max(0, ...ofs.map(shownCells));
  // A narrow window drops what explains least, in turn: the share a part belongs to, then the use, and only
  // then cuts the names.
  const swatch = INDENT + SWATCH;
  const longest = Math.max(0, ...named.map(({ key }) => shownCells(key.name)));
  const after = (used: boolean, of: boolean) =>
    KEY_GAP.length +
    reservedWidth +
    (used ? KEY_GAP.length + usedWidth : 0) +
    (of ? KEY_GAP.length + ofWidth : 0);
  const fits = (used: boolean, of: boolean) => swatch + longest + after(used, of) <= pen.columns;
  const showOf = ofWidth > 0 && fits(true, true);
  const showUsed = showOf || fits(true, false);
  const names = Math.min(
    longest,
    Math.max(NAME_MIN, pen.columns - swatch - after(showUsed, showOf)),
  );
  const heads =
    " ".repeat(SWATCH + names) +
    KEY_GAP +
    pad(KEY_HEADS.reserved, reservedWidth, true) +
    (showUsed ? KEY_GAP + pad(KEY_HEADS.used, usedWidth, true) : "");
  return [
    "",
    INDENT_TEXT + pen.dim(heads),
    ...named.map(
      ({ key, glyph, paint, tone }, at) =>
        INDENT_TEXT +
        paint(glyph) +
        SWATCH_GAP +
        paint(pad(cut(key.name, names, false, pen.dots), names, false)) +
        KEY_GAP +
        tone(pad(reserved[at] ?? "", reservedWidth, true)) +
        (showUsed && key.used ? KEY_GAP + pad(used[at] ?? "", usedWidth, true) : "") +
        (showOf && key.of
          ? KEY_GAP +
            (key.used ? "" : " ".repeat(usedWidth + KEY_GAP.length)) +
            pen.dim(ofs[at] ?? "")
          : ""),
    ),
  ];
}
