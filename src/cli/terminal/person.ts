/**
 * The renderer for a person at a terminal. Colour only means something: green is running or done, yellow is
 * what needs attention, bold is the answer or what you type, dim is what is secondary. The width is the one of
 * the terminal: the prose wraps, a command is cut in the middle, and columns leave in the order a table declares.
 */

import { present } from "../../domain/present.ts";
import { cellsOf } from "./bar.ts";
import type { Block, Column, Doc, Fact, Inline, Mark, Row, Step, Value } from "./blocks.ts";
import { type Context, NUMBERS, text } from "./values.ts";
import { cells, head, tail } from "./width.ts";

const ESCAPE = String.fromCharCode(27);
const CSI = `${ESCAPE}[`;
const ANSI = new RegExp(`${ESCAPE}\\[[0-9;]*m`, "g");
const width = (shown: string) => cells(shown.replaceAll(ANSI, ""));

const INDENT = 2;
const GAP = 2;
const GAP_TEXT = " ".repeat(GAP);
const INDENT_TEXT = " ".repeat(INDENT);
/** The room a column that takes what is left keeps, before the other text columns are cut. */
const FLEX_MIN = 30;
/** What it keeps when nothing else can give any more. */
const FLEX_FLOOR = 12;
/** A text column is never wider than this: a long name is cut, the line stays in the window. */
const TEXT_MAX = 28;
/** And never narrower than this, unless the text is shorter. */
const TEXT_MIN = 8;
/** A text is shortened to this before a column that can be dropped is dropped. */
const TEXT_COMFORT = 14;
/** What is read whole or not at all. */
const WHOLE: ReadonlySet<string> = new Set(["state", "id"]);
/** What a word that does not fit a line keeps at least. */
const WORD_MIN = 8;
/** How much of a cut line is kept at its end: the end of a command tells which it is. */
const TAIL = 0.45;
/** A bar is never longer than this, and keeps the margin of the other blocks on both sides. */
const BAR_MAX = 60;
/** The colour of each job in a bar, in turn: they tell parts apart, and the glyphs do it without colour. */
const JOB_COLOURS = [35, 34, 95, 94] as const;
const SMALL_COLOUR = 36;
/** The heads of the two number columns of the key of a bar, and the space between its columns. */
const KEY_HEADS = { reserved: "reserved", used: "in use" } as const;
const KEY_GAP = "   ";
/** Threads go side by side from this width; below it, each is stacked, the three parts one under the other. */
const SIDE_FROM = 100;
/** A title is cut to this in the first column. */
const TITLE_MAX = 22;
const BESIDE_GAP = 3;
/** A column of steps is not squeezed below this: the window then stacks them. */
const STEP_MIN = 16;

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
    if (cells(shown) <= room) return shown;
    const kept = Math.max(0, room - dots.length);
    if (!middle) return head(shown, kept) + dots;
    const end = Math.floor(kept * TAIL);
    return head(shown, kept - end) + dots + tail(shown, end);
  };
  /** The value of a row under a column: a row has one under each, `b.table` guarantees the width. */
  const valueAt = (row: Row, at: number): Value =>
    present(row[at], `value ${at} in a row of ${row.length}: b.table guarantees the width`);
  const middled = (value: Value) => value.t === "command" || value.t === "path";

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
    let room = Math.max(WORD_MIN, context.columns - first);
    for (const word of words) {
      // A word wider than a whole line is cut: no line is ever wider than the window.
      const whole = Math.max(WORD_MIN, context.columns - (lines.length === 0 ? first : hang));
      const original = parts.find(
        (part): part is Value => typeof part !== "string" && written(part) === word.text,
      );
      if (cells(word.text.trimEnd()) > whole) {
        const kept = cut(word.text.trimEnd(), whole, original ? middled(original) : false);
        word.shown = original ? piece({ t: "text", v: kept }, tone) : undefined;
        word.text = kept;
      }
      const long = cells(word.text.trimEnd());
      if (line.length > 0 && used + long > room) {
        lines.push(line);
        line = [];
        used = 0;
        room = Math.max(WORD_MIN, context.columns - hang);
      }
      if (line.length === 0 && word.shown === undefined) word.text = word.text.trimStart();
      line.push(word);
      used += cells(word.text);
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
    type Shown = { column: Column; at: number };
    let shown: Shown[] = one.columns.map((column, at) => ({ column, at }));
    const natural = ({ column, at }: Shown) =>
      Math.max(
        cells(column.head),
        ...siblings(one)
          .flatMap((other) => other.rows)
          .map((row) => width(written(valueAt(row, at)))),
      );
    const isText = (one: Shown) => !NUMBERS.has(one.column.of);
    // A state or an id is read whole or not at all: only the other texts give way.
    const cuttable = (one: Shown) => isText(one) && !WHOLE.has(one.column.of);

    /** The width of each shown column, or undefined when they cannot fit the window as they are. */
    const solve = (least: number, floor: number): Map<Shown, number> | undefined => {
      const widths = new Map<Shown, number>();
      const avail = context.columns - INDENT - GAP * (shown.length - 1);
      const flex = shown.find((one) => one.column.flex);
      for (const one of shown)
        if (one !== flex)
          widths.set(one, cuttable(one) ? Math.min(natural(one), TEXT_MAX) : natural(one));
      const others = () => [...widths.values()].reduce((sum, one) => sum + one, 0);
      const reserved = flex ? Math.min(natural(flex), FLEX_MIN) : 0;
      while (others() + reserved > avail) {
        const widest = [...widths]
          .filter(([one, wide]) => cuttable(one) && wide > Math.min(natural(one), least))
          .sort((a, b) => b[1] - a[1])[0];
        if (!widest) break;
        widths.set(widest[0], widest[1] - 1);
      }
      const left = avail - others();
      if (flex) {
        if (left < Math.min(natural(flex), floor)) return undefined;
        widths.set(flex, Math.min(natural(flex), left));
      } else if (left < 0) return undefined;
      return widths;
    };
    // A column that was declared droppable leaves before a text is shortened to nothing much.
    const declaredDrop = () =>
      shown
        .filter((one) => one.column.drop)
        .sort((a, b) => (b.column.drop ?? 0) - (a.column.drop ?? 0))[0];
    let widths =
      solve(TEXT_COMFORT, FLEX_MIN) ?? (declaredDrop() ? undefined : solve(TEXT_MIN, FLEX_FLOOR));
    while (!widths) {
      const declared = declaredDrop();
      // What no table declared leaves from the right, and the first column stays whatever the window.
      const leaving = declared ?? (shown.length > 1 ? shown.at(-1) : undefined);
      if (leaving) {
        shown = shown.filter((one) => one !== leaving);
        widths =
          solve(TEXT_COMFORT, FLEX_MIN) ??
          (declaredDrop() ? undefined : solve(TEXT_MIN, FLEX_FLOOR));
      } else {
        const [only] = shown;
        widths = new Map(only ? [[only, context.columns - INDENT]] : []);
      }
    }
    const room = (one: Shown) => widths.get(one) ?? 0;
    const line = (parts: string[]) => (" ".repeat(INDENT) + parts.join(" ".repeat(GAP))).trimEnd();
    const last = shown.at(-1);
    /** The last column ends its line: padding it would only leave blanks behind its text. */
    const fit = (text: string, one: Shown) =>
      one === last && isText(one) ? text : pad(text, room(one), !isText(one));
    const cell = (value: Value, one: Shown) =>
      fit(look(value, cut(written(value), room(one), middled(value))), one);
    return [
      line(shown.map((one) => fit(dim(cut(one.column.head, room(one), false)), one))),
      ...one.rows.map((row) => line(shown.map((one) => cell(valueAt(row, one.at), one)))),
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

  const glyphs = context.unicode
    ? { jobs: ["█", "▓"], small: "▒", free: "░" }
    : { jobs: ["#", "="], small: "%", free: "." };
  const bar = ({ parts, hidden }: Extract<Block, { kind: "bar" }>): string[] => {
    const room = context.columns - INDENT;
    const cellsOfParts = cellsOf(
      parts.map((part) => part.gb),
      Math.min(BAR_MAX, room - INDENT),
    );
    let jobs = 0;
    const looks = parts.map((part) => {
      if (part.look === "free") return { glyph: glyphs.free, paint: dim };
      if (part.look === "small") return { glyph: glyphs.small, paint: paint(SMALL_COLOUR, 39) };
      const at = jobs++;
      return {
        glyph: glyphs.jobs[at % glyphs.jobs.length] ?? "#",
        paint: paint(JOB_COLOURS[at % JOB_COLOURS.length] ?? 35, 39),
      };
    });
    const drawn = parts.map((_, at) => (looks[at]?.glyph ?? "").repeat(cellsOfParts[at] ?? 0));
    // The key: one line for each named part, its swatch the glyph of its segment, in the columns reserved and in use.
    const named = parts.flatMap((part, at) => {
      const look = looks[at];
      return part.key && look ? [{ key: part.key, look }] : [];
    });
    const reserved = named.map(({ key }) => written(key.reserved));
    const used = named.map(({ key }) => (key.used ? written(key.used) : ""));
    const ofs = named.map(({ key }) => (key.of ? `of ${written(key.of)}` : ""));
    const [reservedWidth, usedWidth, ofWidth] = [
      Math.max(width(KEY_HEADS.reserved), ...reserved.map(width)),
      Math.max(width(KEY_HEADS.used), ...used.map(width)),
      Math.max(0, ...ofs.map(width)),
    ];
    // A narrow window drops what explains least, in turn: the share a part belongs to, then the use, and only
    // then cuts the names.
    const swatch = INDENT + 2;
    const longest = Math.max(0, ...named.map(({ key }) => width(key.name)));
    const after = (used: boolean, of: boolean) =>
      KEY_GAP.length +
      reservedWidth +
      (used ? KEY_GAP.length + usedWidth : 0) +
      (of ? KEY_GAP.length + ofWidth : 0);
    const fits = (used: boolean, of: boolean) =>
      swatch + longest + after(used, of) <= context.columns;
    const showOf = ofWidth > 0 && fits(true, true);
    const showUsed = showOf || fits(true, false);
    const names = Math.min(
      longest,
      Math.max(4, context.columns - swatch - after(showUsed, showOf)),
    );
    const lines = named.map(({ key, look }, at) => {
      const tone = look.glyph === glyphs.free ? dim : (shown: string) => shown;
      return (
        INDENT_TEXT +
        look.paint(look.glyph) +
        " " +
        look.paint(pad(cut(key.name, names, false), names, false)) +
        KEY_GAP +
        tone(pad(reserved[at] ?? "", reservedWidth, true)) +
        (showUsed && key.used ? KEY_GAP + pad(used[at] ?? "", usedWidth, true) : "") +
        (showOf && key.of
          ? KEY_GAP + (key.used ? "" : " ".repeat(usedWidth + KEY_GAP.length)) + dim(ofs[at] ?? "")
          : "")
      );
    });
    return [
      INDENT_TEXT + drawn.map((one, at) => looks[at]?.paint(one) ?? one).join(""),
      ...(lines.length > 0
        ? [
            "",
            INDENT_TEXT +
              dim(
                " ".repeat(2 + names) +
                  KEY_GAP +
                  pad(KEY_HEADS.reserved, reservedWidth, true) +
                  (showUsed ? KEY_GAP + pad(KEY_HEADS.used, usedWidth, true) : ""),
              ),
            ...lines,
          ]
        : []),
      ...(hidden > 0 ? [`${INDENT_TEXT}${dim(`+${hidden} more`)}`] : []),
    ];
  };
  const text_ = (parts: Inline) =>
    parts.map((part) => (typeof part === "string" ? part : written(part))).join("");

  const bad = paint(31, 39);
  const signs: Record<Mark, string> = context.unicode
    ? {
        passed: good("✓"),
        failed: bad("✗"),
        running: good("●"),
        waiting: "○",
        you: warn("!"),
        more: " ",
      }
    : {
        passed: good("ok"),
        failed: bad("x "),
        running: good("* "),
        waiting: "o ",
        you: warn("!!"),
        more: "  ",
      };
  /** One step as text without escapes, then painted: the sign, the name in the tone of its part, the facts dim. */
  const stepText = (step: Step) => step.name + (step.facts.length ? ` ${text_(step.facts)}` : "");
  const stepWidth = (step: Step) => markWidth + 1 + cells(stepText(step));
  const stepShown = (step: Step, room: number, tone: Painter): string => {
    const sign = `${signs[step.mark]} `;
    const left = Math.max(WORD_MIN, room - markWidth - 1);
    const facts = step.facts.length ? ` ${text_(step.facts)}` : "";
    const nameTone = step.mark === "you" ? warn : tone;
    if (cells(step.name) + cells(facts) <= left)
      return sign + nameTone(step.name) + (facts ? dim(facts) : "");
    // Too long: the facts keep their room as far as the name can still be read, else the whole line is cut.
    const nameRoom = left - cells(facts);
    if (facts && nameRoom >= TEXT_COMFORT)
      return sign + nameTone(cut(step.name, nameRoom, false)) + dim(facts);
    return sign + nameTone(cut(step.name + facts, left, false));
  };
  const same = (parts: readonly Step[]) => Math.max(0, ...parts.map(stepWidth));

  const threads = doc.flatMap((block) => (block.kind === "thread" ? [block] : []));
  type Thread = (typeof threads)[number];
  const PARTS = ["done", "now", "next"] as const;
  const tones: Record<(typeof PARTS)[number], Painter> = {
    done: dim,
    now: bold,
    next: (shown) => shown,
  };
  const titleOf = (one: Thread, room: number) => {
    const shown = cut(written(one.title), room, false);
    return one.title.t === "session" && !one.title.name ? dim(shown) : bold(shown);
  };
  /** The widths of title, done, now, next when the window holds them side by side, or undefined when it does not. */
  const beside = (): number[] | undefined => {
    if (context.columns < SIDE_FROM) return undefined;
    const title = Math.min(
      TITLE_MAX,
      Math.max(0, ...threads.map((one) => cells(written(one.title)))),
    );
    const parts = PARTS.map((part) =>
      Math.max(cells(part), same(threads.flatMap((one) => one[part]))),
    );
    const widths = [title, ...parts];
    const avail = context.columns - BESIDE_GAP * (widths.length - 1);
    while (widths.reduce((sum, one) => sum + one, 0) > avail) {
      let widest = 1;
      for (let at = 2; at < widths.length; at++)
        if ((widths[at] ?? 0) > (widths[widest] ?? 0)) widest = at;
      if ((widths[widest] ?? 0) <= STEP_MIN) return undefined;
      widths[widest] = (widths[widest] ?? 0) - 1;
    }
    return widths;
  };
  const side = beside();
  const thread = (one: Thread, first: boolean): string[] => {
    if (!side) {
      const labels = Math.max(...PARTS.map((part) => part.length));
      const hang = INDENT + labels + GAP;
      return [
        titleOf(one, context.columns),
        ...PARTS.flatMap((part) =>
          one[part].map(
            (step, at) =>
              INDENT_TEXT +
              (at === 0 ? dim(part.padEnd(labels)) : " ".repeat(labels)) +
              GAP_TEXT +
              stepShown(step, context.columns - hang, tones[part]),
          ),
        ),
      ];
    }
    const [titleRoom = 0, ...rooms] = side;
    const height = Math.max(1, ...PARTS.map((part) => one[part].length));
    const heads = first
      ? [
          " ".repeat(titleRoom + BESIDE_GAP) +
            PARTS.map((part, at) => pad(dim(part), rooms[at] ?? 0, false))
              .join(" ".repeat(BESIDE_GAP))
              .trimEnd(),
        ]
      : [];
    return [
      ...heads,
      ...Array.from({ length: height }, (_, row) => {
        const cellsOfRow = PARTS.map((part, at) => {
          const step = one[part][row];
          return pad(
            step ? stepShown(step, rooms[at] ?? 0, tones[part]) : "",
            rooms[at] ?? 0,
            false,
          );
        });
        const title = row === 0 ? titleOf(one, titleRoom) : "";
        return [pad(title, titleRoom, false), ...cellsOfRow].join(" ".repeat(BESIDE_GAP)).trimEnd();
      }),
    ];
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
        // A title that leaves no room for a word of its aside keeps the whole aside for the lines below.
        const crowded = context.columns - width(block.title) - GAP < WORD_MIN;
        const [first = "", ...rest] = crowded
          ? ["", ...wrap(block.aside, GAP, GAP, dim)]
          : wrap(block.aside, width(block.title) + GAP, GAP, dim);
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
      case "bar":
        lines.push(...bar(block));
        break;
      case "thread":
        lines.push(...thread(block, block === threads[0]));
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
