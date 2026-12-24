/** Aligned labels and their text, for a person: the labels of a whole page line up. */
import type { Doc, Fact, Mark } from "./blocks.ts";
import { GAP_TEXT, INDENT_TEXT, type Pen, pad, shownCells } from "./pen.ts";
import { wrap } from "./wrap.ts";

/** The sign of each mark of a fact: done reads as passed, attention as what waits for the person. */
const SIGN_OF: Record<NonNullable<Fact["mark"]>, Mark> = { done: "passed", attention: "you" };

export function factsLines(rows: readonly Fact[], doc: Doc, pen: Pen): string[] {
  const all = doc.flatMap((block) => (block.kind === "facts" ? block.rows : []));
  const named = (fact: Fact) =>
    typeof fact.label === "string" ? fact.label : pen.written(fact.label);
  const labels = Math.max(...all.map((fact) => shownCells(named(fact))));
  const marked = all.some((fact) => fact.mark);
  return rows.flatMap((fact) => {
    const label =
      typeof fact.label === "string" ? pen.dim(fact.label) : pen.look(fact.label, named(fact));
    const sign = fact.mark ? pen.sign(SIGN_OF[fact.mark]) : " ".repeat(pen.signCells);
    const mark = marked ? `${sign} ` : "";
    const head = `${INDENT_TEXT}${mark}${pad(label, labels, false)}${GAP_TEXT}`;
    const hang = shownCells(head);
    return [
      ...wrap(fact.text, hang, hang, pen).map((line, at) =>
        at ? " ".repeat(hang) + line : head + line,
      ),
      ...(fact.detail ?? []).flatMap((detail) =>
        wrap(detail, hang, hang, pen, pen.dim).map((line) => " ".repeat(hang) + line),
      ),
    ];
  });
}
