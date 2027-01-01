/**
 * A table for a person: which columns the window holds and how wide, then their lines. The widths are chosen
 * from what each column would take uncut, so that choice knows nothing of values or colours.
 */
import { present } from "../../domain/present.ts";
import type { Block, Column, Doc, Kind, Row, Value } from "./blocks.ts";
import {
  GAP,
  GAP_TEXT,
  INDENT,
  INDENT_TEXT,
  type Pen,
  pad,
  shownCells,
  TEXT_COMFORT,
} from "./pen.ts";
import { NUMBERS } from "./values.ts";
import { cells } from "./width.ts";
import { cut, middled } from "./wrap.ts";

type Table = Extract<Block, { kind: "table" }>;

/** The room a column that takes what is left keeps, before the other text columns are cut. */
const FLEX_MIN = 30;
/** What it keeps when nothing else can give any more. */
const FLEX_FLOOR = 12;
/** A text column is never wider than this: a long name is cut, the line stays in the window. */
const TEXT_MAX = 28;
/** And never narrower than this, unless the text is shorter. */
const TEXT_MIN = 8;
/** What is read whole or not at all. */
const WHOLE: ReadonlySet<Kind> = new Set<Kind>(["state", "id"]);

/** A column, where its value is in a row, and the cells it takes when nothing is cut. */
interface Sized {
  column: Column;
  at: number;
  natural: number;
}

const isText = ({ column }: Sized) => !NUMBERS.has(column.of);
// A state or an id is read whole or not at all: only the other texts give way.
const cuttable = (one: Sized) => isText(one) && !WHOLE.has(one.column.of);

/**
 * The width of each column, or undefined when they cannot fit the window as they are: texts give way down to
 * `least`, and the column that takes what is left down to `floor`.
 */
function solve(
  columns: readonly Sized[],
  width: number,
  least: number,
  floor: number,
): Map<Sized, number> | undefined {
  const widths = new Map<Sized, number>();
  const avail = width - INDENT - GAP * (columns.length - 1);
  const flex = columns.find((one) => one.column.flex);
  for (const one of columns)
    if (one !== flex)
      widths.set(one, cuttable(one) ? Math.min(one.natural, TEXT_MAX) : one.natural);
  const others = () => [...widths.values()].reduce((sum, one) => sum + one, 0);
  const reserved = flex ? Math.min(flex.natural, FLEX_MIN) : 0;
  while (others() + reserved > avail) {
    const widest = [...widths]
      .filter(([one, wide]) => cuttable(one) && wide > Math.min(one.natural, least))
      .sort((a, b) => b[1] - a[1])[0];
    if (!widest) break;
    widths.set(widest[0], widest[1] - 1);
  }
  const left = avail - others();
  if (flex) {
    if (left < Math.min(flex.natural, floor)) return undefined;
    widths.set(flex, Math.min(flex.natural, left));
  } else if (left < 0) return undefined;
  return widths;
}

/** The columns the window keeps, in their order, and the width of each. */
function fitted(all: readonly Sized[], width: number) {
  let shown = all;
  for (;;) {
    const declared = shown
      .filter((one) => one.column.drop)
      .sort((a, b) => (b.column.drop ?? 0) - (a.column.drop ?? 0))[0];
    // A column that was declared droppable leaves before a text is shortened to nothing much.
    const widths =
      solve(shown, width, TEXT_COMFORT, FLEX_MIN) ??
      (declared ? undefined : solve(shown, width, TEXT_MIN, FLEX_FLOOR));
    if (widths) return { shown, widths };
    // What no table declared leaves from the right, and the first column stays whatever the window.
    const leaving = declared ?? (shown.length > 1 ? shown.at(-1) : undefined);
    if (!leaving) return { shown, widths: new Map(shown.map((one) => [one, width - INDENT])) };
    shown = shown.filter((one) => one !== leaving);
  }
}

/** The value of a row under a column: a row has one under each, `b.table` guarantees the width. */
const valueAt = (row: Row, at: number): Value =>
  present(row[at], `value ${at} in a row of ${row.length}: b.table guarantees the width`);

/** The heads that make tables one family: those after the first column. */
const family = ({ columns }: Table) =>
  columns
    .slice(1)
    .map((one) => one.head)
    .join("|");

/** The lines of a table, and the table as the window holds it: the columns that are drawn, and their values. */
export function tableDrawing(table: Table, doc: Doc, pen: Pen): { lines: string[]; drawn: Table } {
  // Tables of the same columns share their widths, so the sections of a page line up.
  const rows = doc.flatMap((block) =>
    block.kind === "table" && family(block) === family(table) ? block.rows : [],
  );
  const { shown, widths } = fitted(
    table.columns.map((column, at) => ({
      column,
      at,
      natural: Math.max(
        cells(column.head),
        ...rows.map((row) => shownCells(pen.written(valueAt(row, at)))),
      ),
    })),
    pen.columns,
  );
  const room = (one: Sized) => widths.get(one) ?? 0;
  const line = (parts: string[]) => (INDENT_TEXT + parts.join(GAP_TEXT)).trimEnd();
  const last = shown.at(-1);
  /** The last column ends its line: padding it would only leave blanks behind its text. */
  const fit = (text: string, one: Sized) =>
    one === last && isText(one) ? text : pad(text, room(one), !isText(one));
  const cell = (value: Value, one: Sized) =>
    fit(pen.look(value, cut(pen.written(value), room(one), middled(value), pen.dots)), one);
  /** What the window holds of each row: each value and its column. */
  const held = table.rows.map((row) => shown.map((one) => ({ one, value: valueAt(row, one.at) })));
  return {
    lines: [
      line(shown.map((one) => fit(pen.dim(cut(one.column.head, room(one), false, pen.dots)), one))),
      ...held.map((row) => line(row.map(({ one, value }) => cell(value, one)))),
    ],
    drawn: {
      ...table,
      columns: shown.map(({ column }) => column),
      rows: held.map((row) => row.map(({ value }) => value)),
    },
  };
}
