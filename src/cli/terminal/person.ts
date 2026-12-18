/**
 * The renderer for a person at a terminal. Colour only means something: green is running or done, yellow is
 * what needs attention, bold is the answer or what you type, dim is what is secondary. The width is the one of
 * the terminal: the prose wraps, a command is cut in the middle, and columns leave in the order a table declares.
 */
import type { Block, Doc, Fact, Inline, Value } from "./blocks.ts";
import { type Context, NUMBERS, text } from "./values.ts";

const ESCAPE = String.fromCharCode(27);
const CSI = `${ESCAPE}[`;
const ANSI = new RegExp(`${ESCAPE}\\[[0-9;]*m`, "g");
const width = (shown: string) => [...shown.replaceAll(ANSI, "")].length;

const INDENT = 2;
const GAP = 2;
const GAP_TEXT = " ".repeat(GAP);
/** The room a column that takes what is left keeps at least, before others leave. */
const FLEX_MIN = 30;
/** How much of a cut line is kept at its end: the end of a command tells which it is. */
const TAIL = 0.45;

type Table = Extract<Block, { kind: "table" }>;
type Painter = (shown: string) => string;

export function renderPerson(doc: Doc, context: Context): string {
  const paint = (on: number, off: number): Painter =>
    context.color ? (shown) => `${CSI}${on}m${shown}${CSI}${off}m` : (shown) => shown;
  const bold = paint(1, 22);
  const dim = paint(2, 22);
  const good = paint(32, 39);
  const warn = paint(33, 39);
  const dots = context.unicode ? "…" : "...";
  const marks = {
    done: context.unicode ? good("✓") : good("ok"),
    attention: context.unicode ? warn("!") : warn("!!"),
  };
  const markWidth = context.unicode ? 1 : 2;

  const written = (value: Value) => text(value, "person", context);
  const look = (value: Value, shown: string): string => {
    if (value.t === "name") return bold(shown);
    if (value.t === "none" || (value.t === "size" && value.expected)) return dim(shown);
    if (value.t === "session" && !value.name) return dim(shown);
    if (value.t === "state" && value.is === "running") return good(shown);
    return shown;
  };
  /** A value in its own look; the tone of the line it is in goes around it. */
  const piece = (value: Value, tone?: Painter) => {
    const shown = look(value, written(value));
    return tone ? tone(shown) : shown;
  };

  const cut = (shown: string, room: number, middle: boolean): string => {
    const letters = [...shown];
    if (letters.length <= room) return shown;
    const kept = room - dots.length;
    if (!middle) return letters.slice(0, kept).join("") + dots;
    const tail = Math.floor(kept * TAIL);
    return (
      letters.slice(0, kept - tail).join("") + dots + letters.slice(letters.length - tail).join("")
    );
  };

  /**
   * Greedy wrap on the spaces of the prose; a value stays in one piece. The tone of a line paints its prose
   * in one stretch, so a line costs a few escape sequences and not one for each word.
   */
  const wrap = (
    parts: Inline,
    first: number,
    hang: number,
    tone: Painter = (shown) => shown,
  ): string[] => {
    type Word = { text: string; shown: string | undefined };
    const words: Word[] = parts.flatMap((part): Word[] =>
      typeof part === "string"
        ? part.split(/(?<= )/).map((text) => ({ text, shown: undefined }))
        : [{ text: written(part), shown: piece(part, tone) }],
    );
    const lines: Word[][] = [];
    let line: Word[] = [];
    let used = 0;
    let room = context.columns - first;
    for (const word of words) {
      const long = [...word.text.trimEnd()].length;
      if (line.length > 0 && used + long > room) {
        lines.push(line);
        line = [];
        used = 0;
        room = context.columns - hang;
      }
      if (line.length === 0 && word.shown === undefined) word.text = word.text.trimStart();
      line.push(word);
      used += [...word.text].length;
    }
    lines.push(line);
    const paint = (line: Word[]): string => {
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
    };
    return lines.map(paint);
  };

  const pad = (shown: string, room: number, right: boolean) => {
    const gap = " ".repeat(Math.max(0, room - width(shown)));
    return right ? gap + shown : shown + gap;
  };

  // Tables of the same columns share their widths, so the lanes of a page line up.
  const siblings = (table: Table) => {
    const same = (other: Table) =>
      other.columns
        .slice(1)
        .map((one) => one.head)
        .join("|") ===
      table.columns
        .slice(1)
        .map((one) => one.head)
        .join("|");
    return doc.filter((block): block is Table => block.kind === "table" && same(block));
  };

  const table = (one: Table): string[] => {
    let shown = one.columns.map((column, at) => ({ column, at }));
    const natural = ({ column, at }: (typeof shown)[number]) =>
      Math.max(
        column.head.length,
        ...siblings(one)
          .flatMap((other) => other.rows)
          .map((row) => width(written(row[at] as Value))),
      );
    const wide = () =>
      INDENT +
      shown.reduce((sum, one) => sum + (one.column.flex ? FLEX_MIN : natural(one)), 0) +
      GAP * (shown.length - 1);
    while (wide() > context.columns) {
      const leaving = shown
        .filter((one) => one.column.drop)
        .sort((a, b) => (b.column.drop ?? 0) - (a.column.drop ?? 0))[0];
      if (!leaving) break;
      shown = shown.filter((one) => one !== leaving);
    }
    const fixed =
      INDENT +
      shown.filter((one) => !one.column.flex).reduce((sum, one) => sum + natural(one), 0) +
      GAP * (shown.length - 1);
    const room = (one: (typeof shown)[number]) =>
      one.column.flex
        ? Math.min(Math.max(FLEX_MIN, context.columns - fixed), natural(one))
        : natural(one);
    const line = (cells: string[]) => (" ".repeat(INDENT) + cells.join(" ".repeat(GAP))).trimEnd();
    const last = shown.at(-1);
    /** The last column ends its line: padding it would only leave blanks behind its text. */
    const fit = (text: string, one: (typeof shown)[number]) =>
      one === last && !NUMBERS.has(one.column.of)
        ? text
        : pad(text, room(one), NUMBERS.has(one.column.of));
    const cell = (value: Value, one: (typeof shown)[number]) => {
      const middle = value.t === "command" || value.t === "path";
      return fit(look(value, cut(written(value), room(one), middle)), one);
    };
    return [
      line(shown.map((one) => fit(dim(one.column.head), one))),
      ...one.rows.map((row) => line(shown.map((one) => cell(row[one.at] as Value, one)))),
    ];
  };

  const facts = (rows: readonly Fact[]): string[] => {
    const all = doc.flatMap((block) => (block.kind === "facts" ? block.rows : []));
    const named = (fact: Fact) =>
      typeof fact.label === "string" ? fact.label : written(fact.label);
    const labels = Math.max(...all.map((fact) => width(named(fact))));
    const marked = all.some((fact) => fact.mark);
    return rows.flatMap((fact) => {
      const label =
        typeof fact.label === "string" ? dim(fact.label) : look(fact.label, named(fact));
      const mark = marked ? `${fact.mark ? marks[fact.mark] : " ".repeat(markWidth)} ` : "";
      const head = `${" ".repeat(INDENT)}${mark}${pad(label, labels, false)}${" ".repeat(GAP)}`;
      const hang = width(head);
      return [
        ...wrap(fact.text, hang, hang).map((line, at) =>
          at ? " ".repeat(hang) + line : head + line,
        ),
        ...(fact.detail ?? []).flatMap((detail) =>
          wrap(detail, hang, hang, dim).map((line) => " ".repeat(hang) + line),
        ),
      ];
    });
  };

  const lines: string[] = [];
  doc.forEach((block, at) => {
    const before = doc[at - 1];
    const sticks = block.kind === "warning" && before?.kind === "summary";
    const under = before?.kind === "section" && (block.kind === "table" || block.kind === "facts");
    if (before && !sticks && !under) lines.push("");
    switch (block.kind) {
      case "summary":
        lines.push(...wrap(block.text, 0, 0, block.tone === "good" ? good : bold));
        break;
      case "section": {
        const [first = "", ...rest] = wrap(block.aside, width(block.title) + GAP, GAP, dim);
        lines.push(
          `${bold(block.title)}${first ? GAP_TEXT + first : ""}`,
          ...rest.map((line) => GAP_TEXT + line),
        );
        break;
      }
      case "facts":
        lines.push(...facts(block.rows));
        break;
      case "table":
        lines.push(...table(block));
        break;
      case "note":
      case "legend":
        lines.push(...wrap(block.text, 0, 0, dim));
        break;
      case "warning":
        lines.push(...wrap(block.text, 0, 0, warn));
        break;
    }
  });
  return lines.join("\n");
}
