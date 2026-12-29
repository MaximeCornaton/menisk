/**
 * The one question Menisk asks of the rules by which a person refuses a command, or asks to be asked: can one speak of
 * this command? Wide on purpose: how an agent judges a rule is its own, so no copy of it is made here. A rule and a
 * command are read as the same text, the queued form of a command as the command it runs, and a command in the two ways
 * an agent may write it before it compares: as typed, and from its words alone.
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
interface Reading {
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

/**
 * The command of these words, past what stands before it, and where its program stands among them: it has no place
 * inside one word, as in `env -S 'npx jest'`.
 */
function commandLine(words: readonly TypedWord[]): {
  line: NormalLine;
  program: number | undefined;
} {
  const texts = words.map(({ text }) => text);
  const start = commandStart(texts);
  const line = NormalLine.of(texts.slice(start));
  return { line, program: line.span && start + line.span.from - 1 };
}

/** Where the queued form stands among the words, from its program to its `--`; undefined when there is none. */
function queuedSpan(words: readonly TypedWord[]): { from: number; to: number } | undefined {
  const { line, program: from } = commandLine(words);
  const [program, verb] = line.words;
  const separator = line.words.indexOf("--");
  if (nameOf(program) !== QUEUE_PROGRAM || verb !== QUEUE_VERB || separator < 0) return undefined;
  return from === undefined ? undefined : { from, to: from + separator + 1 };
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

/** The last word a rule may start at: the program, any word when it has no place. */
const programOf = ({ words }: Stage): number => commandLine(words).program ?? words.length - 1;

/**
 * The words of the first command of a run, each as the text it gives, then what follows them. A rule may start at each
 * word up to the program, so that no list of what may stand before one is needed, and at the base name of a program
 * written with its path.
 */
function readingFrom(words: readonly string[], program: number, rest: string): Reading {
  const starts: number[] = [];
  let at = 0;
  for (const word of words.slice(0, program + 1)) {
    starts.push(at);
    at += word.length;
  }
  const named = words[program]?.trimEnd() ?? "";
  const path = named.lastIndexOf("/");
  const last = starts.at(-1);
  if (path >= 0 && last !== undefined) starts.push(last + path + 1);
  return { text: ended(words.join("") + rest), starts };
}

/**
 * The two readings of a command, or of a pipeline: as typed, which a rule on a redirection needs, and from the words
 * alone, without redirections, one space between words and ` | ` between commands, each from its program on.
 */
function readingsOf(stages: readonly Stage[]): Reading[] {
  const [first, ...others] = stages.map(unqueued);
  if (!first) return [];
  const program = programOf(first);
  const spaced = (words: readonly TypedWord[]) => words.map(({ text }) => plainText(`${text} `));
  const typed = others.flatMap(({ head, words }) => [head, ...words.map(({ typed }) => typed)]);
  const bare = others.map((stage) => `| ${spaced(stage.words.slice(programOf(stage))).join("")}`);
  return [
    readingFrom(
      first.words.map(({ typed }) => plainText(typed)),
      program,
      typed.map(plainText).join(""),
    ),
    readingFrom(spaced(first.words), program, bare.join("")),
  ];
}

/** The rules that may speak of a command, given alone as a run of one stage, or of the pipeline it stands in. */
export function rulesSpeakingOf(rules: readonly Refusal[], stages: readonly Stage[]): Refusal[] {
  const readings = readingsOf(stages);
  return rules.filter((rule) => readings.some((reading) => holds(rule, reading)));
}
