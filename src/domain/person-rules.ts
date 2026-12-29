/**
 * The one question Menisk asks of the rules by which a person refuses a command, or asks to be asked: can one speak of
 * this command? Wide on purpose: how an agent judges a rule is its own, so no copy of it is made here, and where the
 * program of a command stands is not guessed: a rule may start at any word. A rule and a command are read as the same
 * text, the queued form of a command as the command it runs, and a command in the two ways an agent may write it before
 * it compares: as typed, and from its words alone.
 */
import {
  BLANKS,
  commandStart,
  type SimpleCommand,
  type Stage,
  type TypedWord,
} from "./shell-line.ts";
import { nameOf } from "./words.ts";

/** A deny or ask rule about shell commands. */
export interface Refusal {
  /** As the person wrote it, `*` standing for any text. */
  pattern: string;
  /** The file that holds it. */
  source: string;
}

/** A command or a pipeline as a rule is asked about it: its text, and the places a rule may start at, in order. */
interface Reading {
  text: string;
  starts: readonly number[];
}

/** The program and the verb of the queued form, before its options and the `--` that ends them. */
const QUEUE_PROGRAM = "menisk";
const QUEUE_VERB = "run";

const SPACES = new RegExp(`[${BLANKS}\n]+`, "g");
/**
 * What a word starts after, and the base name of one written with its path. Matched and not looked behind for, which
 * takes a time that grows with the square of the length of a long word.
 */
const BEFORE_A_START = / |\/(?=[^ /]* )/g;

/** What a rule and a command are both read as: `|&` is a pipe as `|` is. */
const plainText = (text: string): string =>
  text
    .replaceAll("\\\n", "")
    .replaceAll("|&", "|")
    .replace(/:\*$/, " *")
    .replaceAll(SPACES, " ")
    .replaceAll(/["'\\]/g, "");

/** A text ends with one space, so that a rule of a whole word finds its end. */
const ended = (text: string): string => `${text.trimEnd()} `;

/** What a pattern holds between its stars. Without a star at its end it ends with a whole word, as a command does. */
function literalsOf(pattern: string): readonly string[] {
  const whole = plainText(pattern.trim());
  return (whole.endsWith("*") ? whole : ended(whole)).split("*");
}

/** None for a pattern without any literal: it speaks of the queued form as well, so nothing goes around it. */
export function refusalsOf(pattern: string, source: string): Refusal[] {
  const literal = literalsOf(pattern).some((part) => part.trim() !== "");
  return literal ? [{ pattern, source }] : [];
}

/** Whether the text holds the literals of the rule in order, the first one at a start. The text need not end there. */
function holds({ pattern }: Refusal, { text, starts }: Reading): boolean {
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

const startsQueued = (words: readonly TypedWord[], at: number): boolean =>
  nameOf(words[at]?.text) === QUEUE_PROGRAM && words[at + 1]?.text === QUEUE_VERB;

/** The stage without the queued forms it holds, wherever they stand, itself when it holds none. */
export function unqueued(stage: Stage): Stage {
  const kept: TypedWord[] = [];
  // Where the queued form that waits for its `--` starts among the kept words.
  let from: number | undefined;
  for (const [at, word] of stage.words.entries()) {
    if (from === undefined && startsQueued(stage.words, at)) from = kept.length;
    kept.push(word);
    if (from !== undefined && word.text === "--") {
      kept.length = from;
      from = undefined;
    }
  }
  return kept.length === stage.words.length ? stage : { head: stage.head, words: kept };
}

/** The words of the command of a stage, past what stands before it. */
export function commandWords({ words }: Stage): string[] {
  const texts = words.map(({ text }) => text);
  return texts.slice(commandStart(texts));
}

function readingOf(written: string): Reading {
  const text = ended(plainText(written));
  const after = Array.from(text.matchAll(BEFORE_A_START), ({ index }) => index + 1);
  return { text, starts: [0, ...after] };
}

/**
 * The two readings of a command, or of a pipeline: as typed, which a rule on a redirection needs, and from the words
 * alone, without redirections, one space between words and ` | ` between commands.
 */
function readingsOf(stages: readonly Stage[]): Reading[] {
  const run = stages.map(unqueued);
  const typed = run.map(
    ({ head, words }, place) => (place ? head : "") + words.map(({ typed }) => typed).join(""),
  );
  const bare = run.map(({ words }) => words.map(({ text }) => text).join(" "));
  return [readingOf(typed.join("")), readingOf(bare.join(" | "))];
}

/**
 * Tells which of these rules may speak of a command: of it alone, or of the pipeline it stands in. Alone too, since a
 * redirection glued to the next operator, as in `a >log|b`, ends a rule that the pipeline as typed does not.
 */
export function speakingOf(
  rules: readonly Refusal[],
): (command: Pick<SimpleCommand, "stage" | "pipeline">) => readonly Refusal[] {
  const among = (stages: readonly Stage[]) => {
    const readings = readingsOf(stages);
    return rules.filter((rule) => readings.some((reading) => holds(rule, reading)));
  };
  // A long pipeline has many commands: it is read once.
  const ofPipelines = new Map<readonly Stage[], readonly Refusal[]>();
  return ({ stage, pipeline }) => {
    const known = ofPipelines.get(pipeline) ?? among(pipeline);
    ofPipelines.set(pipeline, known);
    return [...new Set([...known, ...among([stage])])];
  };
}
