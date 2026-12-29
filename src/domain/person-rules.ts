/**
 * The one question Menisk asks of the rules by which a person refuses a command, or asks to be asked: can one speak of
 * this command? Wide on purpose: how an agent judges a rule is its own, so no copy of it is made here. A rule and a
 * command are read as the same text, and the queued form of a command as the command it runs.
 */
import { DEEPEST_WRAPPERS, NormalLine } from "./command-line.ts";
import { BLANKS, commandStart, type Stage, type TypedWord } from "./shell-line.ts";
import { nameOf } from "./words.ts";

/** A deny or ask rule about shell commands. */
export interface Refusal {
  /** As the person wrote it, `*` standing for any text. */
  pattern: string;
  /** The file that holds it. */
  source: string;
}

/** A command or a pipeline as a rule is asked about it: its text, and the places a rule may start at, in order. */
export interface Reading {
  text: string;
  starts: readonly number[];
}

/** The program and the verb of the queued form, before its options and the `--` that ends them. */
const QUEUE_PROGRAM = "menisk";
const QUEUE_VERB = "run";

const SPACES = new RegExp(`[${BLANKS}\n]+`, "g");

/** What a rule and a command are both read as. */
export const plainText = (text: string): string =>
  text
    .replaceAll("\\\n", "")
    .replace(/:\*$/, " *")
    .replaceAll(SPACES, " ")
    .replaceAll(/["'\\]/g, "");

/** What a pattern holds between its stars. */
const literalsOf = (pattern: string): readonly string[] => plainText(pattern.trim()).split("*");

/** None for a pattern without any literal: it speaks of the queued form as well, so nothing goes around it. */
export function refusalsOf(pattern: string, source: string): Refusal[] {
  const literal = literalsOf(pattern).some((part) => part.trim() !== "");
  return literal ? [{ pattern, source }] : [];
}

/** Whether the text holds the literals of the rule in order, the first one at a start. No end is asked, for any rule. */
export function maySpeakOf({ pattern }: Refusal, { text, starts }: Reading): boolean {
  const [first = "", ...others] = literalsOf(pattern);
  // The earliest start leaves the most text to the literals that follow.
  let at = starts.find((start) => text.startsWith(first, start));
  if (at === undefined) return false;
  at += first.length;
  for (const literal of others) {
    const found = text.indexOf(literal, at);
    if (found < 0) return false;
    at = found + literal.length;
  }
  return true;
}

/** Where the queued form stands among the words, from its program to its `--`; undefined when there is none. */
function queuedSpan(words: readonly TypedWord[]): { from: number; to: number } | undefined {
  const texts = words.map(({ text }) => text);
  const start = commandStart(texts);
  const line = NormalLine.of(texts.slice(start));
  const [program, verb] = line.words;
  const separator = line.words.indexOf("--");
  if (nameOf(program) !== QUEUE_PROGRAM || verb !== QUEUE_VERB || separator < 0 || !line.span)
    return undefined;
  const from = start + line.span.from - 1;
  return { from, to: from + separator + 1 };
}

/** The stage without the queued forms it holds, itself when it holds none. */
export function unqueued(stage: Stage): Stage {
  let { words } = stage;
  // A queued form may stand in another one; past any depth a person writes, it is read as written.
  for (let depth = 0; depth < DEEPEST_WRAPPERS; depth++) {
    const span = queuedSpan(words);
    if (!span) break;
    words = [...words.slice(0, span.from), ...words.slice(span.to)];
  }
  return words === stage.words ? stage : { head: stage.head, words };
}

/** The words of the command of a stage, past what stands before it. */
export function commandWords({ words }: Stage): string[] {
  const texts = words.map(({ text }) => text);
  return texts.slice(commandStart(texts));
}

/** A text ends with one space, so that a rule of a whole word finds its end. */
const ended = (text: string): string => `${text.trimEnd()} `;

/** A pipeline is asked from its start. */
export function pipelineReading(pipeline: readonly Stage[]): Reading {
  const text = pipeline
    .map(unqueued)
    .flatMap(({ head, words }) => [head, ...words.map(({ typed }) => typed)])
    .map(plainText)
    .join("");
  return { text: ended(text.trimStart()), starts: [0] };
}

/**
 * A command is asked from each of its words up to its program, so that no list of what may stand before a program is
 * needed, and from the base name of a program written with its path.
 */
export function commandReading(stage: Stage): Reading {
  const { words } = unqueued(stage);
  const texts = words.map(({ text }) => text);
  const start = commandStart(texts);
  const { span } = NormalLine.of(texts.slice(start));
  // Inside a word, as in `env -S 'npx jest'`, the program has no place: every word may be its start.
  const program = span ? start + span.from - 1 : words.length - 1;
  const pieces = words.map(({ typed }) => plainText(typed));
  const starts: number[] = [];
  let at = 0;
  for (const piece of pieces.slice(0, program + 1)) {
    starts.push(at);
    at += piece.length;
  }
  const named = plainText(texts[program] ?? "");
  const path = named.lastIndexOf("/");
  const last = starts.at(-1);
  if (path >= 0 && last !== undefined) starts.push(last + path + 1);
  return { text: ended(pieces.join("")), starts };
}
