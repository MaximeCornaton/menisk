/**
 * The renderer for what is read through a pipe, by an agent or a script: plain, compact and stable. No colour,
 * no padding, no legend, one lowercase head line for a table. Every byte is read by a model, so nothing is
 * there for the eye only, and a command in a table is cut when it is long: one of a thousand files is paid for
 * at each reading. Prose keeps its values whole.
 */
import type { Doc, Value } from "./blocks.ts";
import { type Context, dotsOf, inline, text } from "./values.ts";
import { cut, middled } from "./wrap.ts";

const TAB = "\t";
/** The cells a command keeps in a table. */
export const COMMAND_MAX = 200;

export function renderPipe(doc: Doc, context: Context): string {
  const write = (parts: Parameters<typeof inline>[0]) => inline(parts, "pipe", context);
  const cell = (value: Value) => {
    const shown = text(value, "pipe", context);
    if (value.t !== "command") return shown;
    return cut(shown, COMMAND_MAX, middled(value), dotsOf(context.unicode));
  };
  const lines: string[] = [];
  for (const block of doc) {
    switch (block.kind) {
      case "summary":
      case "note":
      case "warning":
        lines.push(write(block.text));
        break;
      case "bar":
        lines.push(
          `memory: ${block.parts
            .flatMap(({ key }) =>
              key
                ? [
                    [
                      cell(key.name),
                      key.used
                        ? `${write([key.reserved])} reserved and ${write([key.used])} in use`
                        : write([key.reserved]),
                      ...(key.of ? [`of ${write([key.of])}`] : []),
                    ].join(" "),
                  ]
                : [],
            )
            .join(", ")}${block.hidden > 0 ? `, +${block.hidden} more` : ""}`,
        );
        break;
      case "thread": {
        const steps = (list: typeof block.done) =>
          list
            .map((step) => [cell(step.name), write(step.facts)].filter(Boolean).join(" "))
            .join("; ");
        lines.push(
          [
            text(block.title, "pipe", context),
            ...(["done", "now", "next"] as const).flatMap((part) =>
              block[part].length ? [`${part}: ${steps(block[part])}`] : [],
            ),
          ].join(", "),
        );
        break;
      }
      case "legend":
      case "signs":
        break;
      case "section":
        lines.push(block.aside.length ? `${block.title}: ${write(block.aside)}` : block.title);
        break;
      case "facts":
        for (const fact of block.rows) {
          const label =
            typeof fact.label === "string" ? fact.label : text(fact.label, "pipe", context);
          lines.push(`${label}: ${write(fact.text)}`);
          for (const detail of fact.detail ?? []) lines.push(`  ${write(detail)}`);
        }
        break;
      case "table":
        // Cells hold spaces ("lint of named files"): a tab is what separates them.
        lines.push(block.columns.map((column) => column.key).join(TAB));
        for (const row of block.rows) lines.push(row.map(cell).join(TAB));
        break;
    }
  }
  return lines.join("\n");
}
