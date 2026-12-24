/**
 * The threads of work, for a person: done, now and next side by side when the window holds them, one under
 * the other when it does not. The threads of a page share their widths.
 */
import type { Block, Doc, Mark, Step } from "./blocks.ts";
import {
  GAP,
  GAP_TEXT,
  INDENT,
  INDENT_TEXT,
  type Painter,
  type Pen,
  pad,
  plain,
  unnamed,
} from "./pen.ts";
import { cells } from "./width.ts";
import { cut, TEXT_COMFORT, WORD_MIN } from "./wrap.ts";

type Thread = Extract<Block, { kind: "thread" }>;

/** Threads go side by side from this width. */
const SIDE_FROM = 100;
/** A title is cut to this in the first column. */
const TITLE_MAX = 22;
const BESIDE_GAP = 3;
const BESIDE_GAP_TEXT = " ".repeat(BESIDE_GAP);
const PARTS = ["done", "now", "next"] as const;

export function threadDrawer(doc: Doc, pen: Pen): (thread: Thread) => string[] {
  const threads = doc.flatMap((block) => (block.kind === "thread" ? [block] : []));
  const signs: Record<Mark, string> = pen.unicode
    ? {
        passed: pen.done,
        failed: pen.bad("✗"),
        running: pen.good("●"),
        waiting: "○",
        you: pen.attention,
        more: " ",
      }
    : {
        passed: pen.done,
        failed: pen.bad("x "),
        running: pen.good("* "),
        waiting: "o ",
        you: pen.attention,
        more: "  ",
      };
  const tones: Record<(typeof PARTS)[number], Painter> = {
    done: pen.dim,
    now: pen.bold,
    next: plain,
  };

  /** The cells of a sign and of the space after it. */
  const signed = pen.signCells + 1;
  const factsText = (step: Step) => (step.facts.length ? ` ${pen.prose(step.facts)}` : "");
  const stepWidth = (step: Step) => signed + cells(step.name + factsText(step));
  /** One step: the sign, the name in the tone of its part, the facts dim. */
  const stepShown = (step: Step, room: number, tone: Painter): string => {
    const sign = `${signs[step.mark]} `;
    const left = Math.max(WORD_MIN, room - signed);
    const facts = factsText(step);
    const nameTone = step.mark === "you" ? pen.warn : tone;
    if (cells(step.name) + cells(facts) <= left)
      return sign + nameTone(step.name) + (facts ? pen.dim(facts) : "");
    // Too long: the facts keep their room as far as the name can still be read, else the whole line is cut.
    const nameRoom = left - cells(facts);
    if (facts && nameRoom >= TEXT_COMFORT)
      return sign + nameTone(cut(step.name, nameRoom, false, pen)) + pen.dim(facts);
    return sign + nameTone(cut(step.name + facts, left, false, pen));
  };
  const titleOf = (one: Thread, room: number) => {
    const shown = cut(pen.written(one.title), room, false, pen);
    return unnamed(one.title) ? pen.dim(shown) : pen.bold(shown);
  };

  /** The widths of title, done, now, next side by side: the widest column of steps gives way first. */
  const beside = (): number[] => {
    const title = Math.min(
      TITLE_MAX,
      Math.max(0, ...threads.map((one) => cells(pen.written(one.title)))),
    );
    const parts = PARTS.map((part) =>
      Math.max(cells(part), ...threads.flatMap((one) => one[part]).map(stepWidth)),
    );
    const widths = [title, ...parts];
    const avail = pen.columns - BESIDE_GAP * (widths.length - 1);
    while (widths.reduce((sum, one) => sum + one, 0) > avail) {
      let widest = 1;
      for (let at = 2; at < widths.length; at++)
        if ((widths[at] ?? 0) > (widths[widest] ?? 0)) widest = at;
      widths[widest] = (widths[widest] ?? 0) - 1;
    }
    return widths;
  };

  const stacked = (one: Thread): string[] => {
    const labels = Math.max(...PARTS.map((part) => part.length));
    const hang = INDENT + labels + GAP;
    return [
      titleOf(one, pen.columns),
      ...PARTS.flatMap((part) =>
        one[part].map(
          (step, at) =>
            INDENT_TEXT +
            (at === 0 ? pen.dim(part.padEnd(labels)) : " ".repeat(labels)) +
            GAP_TEXT +
            stepShown(step, pen.columns - hang, tones[part]),
        ),
      ),
    ];
  };

  const sideBySide = (one: Thread, [titleRoom = 0, ...rooms]: readonly number[]): string[] => {
    const height = Math.max(1, ...PARTS.map((part) => one[part].length));
    // The first thread of the page names the columns for all of them.
    const heads =
      one === threads[0]
        ? [
            " ".repeat(titleRoom + BESIDE_GAP) +
              PARTS.map((part, at) => pad(pen.dim(part), rooms[at] ?? 0, false))
                .join(BESIDE_GAP_TEXT)
                .trimEnd(),
          ]
        : [];
    return [
      ...heads,
      ...Array.from({ length: height }, (_, row) => {
        const steps = PARTS.map((part, at) => {
          const step = one[part][row];
          return pad(
            step ? stepShown(step, rooms[at] ?? 0, tones[part]) : "",
            rooms[at] ?? 0,
            false,
          );
        });
        const title = row === 0 ? titleOf(one, titleRoom) : "";
        return [pad(title, titleRoom, false), ...steps].join(BESIDE_GAP_TEXT).trimEnd();
      }),
    ];
  };

  const widths = pen.columns < SIDE_FROM ? undefined : beside();
  return (one) => (widths ? sideBySide(one, widths) : stacked(one));
}
