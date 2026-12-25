/**
 * The renderer for a person at a terminal. Colour only means something: green is running or done, yellow is
 * what needs attention, bold is the answer or what you type, dim is what is secondary. The width is the one of
 * the terminal: the prose wraps, a command is cut in the middle, and columns leave in the order a table declares.
 *
 * Here the blocks of a page are put together; a block with a layout of its own has its module.
 */
import { barLines } from "./bar.ts";
import type { Block, Doc } from "./blocks.ts";
import { factsLines } from "./facts.ts";
import { GAP, GAP_TEXT, type Pen, penOf, shownCells } from "./pen.ts";
import { tableLines } from "./table.ts";
import { threadDrawer } from "./thread.ts";
import { type Context, signsMeant } from "./values.ts";
import { WORD_MIN, wrap } from "./wrap.ts";

/** A title and its aside, which hangs under it. */
function sectionLines({ title, aside }: Extract<Block, { kind: "section" }>, pen: Pen): string[] {
  // A title that leaves no room for a word of its aside keeps the whole aside for the lines below.
  const crowded = pen.columns - shownCells(title) - GAP < WORD_MIN;
  const [first = "", ...rest] = crowded
    ? ["", ...wrap(aside, GAP, GAP, pen, pen.dim)]
    : wrap(aside, shownCells(title) + GAP, GAP, pen, pen.dim);
  return [
    `${pen.bold(title)}${first ? GAP_TEXT + first : ""}`,
    ...rest.map((line) => GAP_TEXT + line),
  ];
}

export function renderPerson(doc: Doc, context: Context): string {
  const pen = penOf(context);
  const threadLines = threadDrawer(doc, pen);
  const linesOf = (block: Block): string[] => {
    switch (block.kind) {
      case "summary":
        return wrap(block.text, 0, 0, pen, block.tone === "good" ? pen.good : pen.bold);
      case "section":
        return sectionLines(block, pen);
      case "facts":
        return factsLines(block.rows, doc, pen);
      case "table":
        return tableLines(block, doc, pen);
      case "bar":
        return barLines(block, pen);
      case "thread":
        return threadLines(block);
      case "note":
      case "legend":
        return wrap(block.text, 0, 0, pen, pen.dim);
      case "signs": {
        const meant = signsMeant(doc);
        return meant.length === 0 ? [] : wrap([meant.join(" ")], 0, 0, pen, pen.dim);
      }
      case "warning":
        return wrap(block.text, 0, 0, pen, pen.warn);
    }
  };
  return doc
    .flatMap((block, at) => {
      const lines = linesOf(block);
      if (lines.length === 0) return [];
      const before = doc[at - 1];
      const sticks = block.kind === "warning" && before?.kind === "summary";
      const under =
        before?.kind === "section" && (block.kind === "table" || block.kind === "facts");
      return before && !sticks && !under ? ["", ...lines] : lines;
    })
    .join("\n");
}
