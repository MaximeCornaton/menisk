/**
 * The one question Menisk asks of the rules by which a person refuses a command, or asks to be asked: may one speak of
 * this command? It is asked of words, never of texts: how an agent rewrites a line before it compares a rule is its own,
 * and changes. It only takes away from a line or changes its spaces, so a rule it can match has all its words in the
 * line; and `menisk run` before a command can only undo a match that holds a piece of that command, or that is anchored
 * where it starts. The reasons are in docs/internals.md.
 */
import { commandStart, type SimpleCommand } from "./shell-line.ts";
import { nameOf } from "./words.ts";

/** A deny or ask rule about shell commands. */
export interface Refusal {
  /** As the person wrote it, `*` standing for any text. */
  pattern: string;
  /** The file that holds it. */
  source: string;
}

/** What a rule is asked about: the whole line of a call and one command of it. */
export interface Asked {
  line: string;
  command: string;
}

/** One command of a line, ready to be asked about. */
interface LineCommand {
  command: SimpleCommand;
  asked: Asked;
  /** When it is written behind `menisk run`: the words of what it queues, asked about without the queued forms. */
  queued?: { runs: readonly string[]; asked: Asked };
}

/** The queued form: these two words, its options, and the `--` that ends them. */
const QUEUE_PROGRAM = "menisk";
const QUEUE_VERB = "run";
const END_OF_OPTIONS = "--";

/** What a word is, for a rule and for a line alike: a run of letters, digits and `_`. */
const WORD_CHARACTER = String.raw`[\p{L}\p{N}_]`;
const WORD = new RegExp(`${WORD_CHARACTER}+`, "gu");
/** A word of a rule and the stars that touch it: next to a star it is only the start, or the end, of a word. */
const WORD_OF_A_RULE = new RegExp(String.raw`(\*?)(${WORD_CHARACTER}+)(?=(\*?))`, "gu");
/** What a rule without any word holds between its stars and its spaces. */
const SIGNS = /[^\s*]+/g;
/** What a line holds between its words and its spaces: where such a rule is looked for. */
const SIGNS_OF_A_LINE = new RegExp(String.raw`(?:(?!${WORD_CHARACTER})\S)+`, "gu");
/** A rule whose start is no word: what it is anchored to may be no word of the command either. */
const STARTS_WITH_A_SIGN = new RegExp(String.raw`^(?!${WORD_CHARACTER}|\*)`, "u");
/** Quotes and backslashes: the shell takes them away, so no word is parted by them. */
const QUOTING = /["'\\]/g;

const joined = (text: string): string => text.replaceAll("\\\n", "");
const unquoted = (text: string): string => joined(text).replaceAll(QUOTING, "");

/** None for a pattern of stars and spaces: it speaks of the queued form as well, so nothing goes around it. */
export function refusalsOf(pattern: string, source: string): Refusal[] {
  return unquoted(pattern).match(SIGNS) ? [{ pattern, source }] : [];
}

/** A rule as it is asked about, read once. */
interface Parsed {
  rule: Refusal;
  /** What the words of a line must all hold: a space beside a word of the rule stands for an end of a word. */
  needles: readonly string[];
  /** Whether it may speak of any command of a line that holds them, and not only of one that holds one of them. */
  ofAnyCommand: boolean;
}

function parsed(rule: Refusal): Parsed {
  const text = unquoted(rule.pattern).trim();
  const words = Array.from(
    text.matchAll(WORD_OF_A_RULE),
    ([, before, word, after]) => `${before ? "" : " "}${word}${after ? "" : " "}`,
  );
  return {
    rule,
    needles: words.length > 0 ? words : (text.match(SIGNS) ?? []),
    ofAnyCommand: words.length === 0 || STARTS_WITH_A_SIGN.test(text),
  };
}

/**
 * Where the needles of a rule are looked for: the words of a text, read with its quotes taken away and with its quotes
 * as spaces, and its signs. Each one once, so that many rules stay quick to look for in a long line.
 */
function searched(text: string): string {
  const bare = unquoted(text);
  const words = `${bare} ${joined(text).replaceAll(QUOTING, " ")}`.match(WORD) ?? [];
  return ` ${[...new Set([...words, ...(bare.match(SIGNS_OF_A_LINE) ?? [])])].join(" ")} `;
}

/** Tells the first of these rules that may speak of a command, undefined when none may. */
export function speakingOf(rules: readonly Refusal[]): (asked: Asked) => Refusal | undefined {
  const all = rules.map(parsed);
  // The commands of a call share their line: the rules it can hold are found once.
  const ofLines = new Map<string, readonly Parsed[]>();
  const heldBy = (line: string) => {
    const words = searched(line);
    return all.filter(({ needles }) => needles.every((needle) => words.includes(needle)));
  };
  return ({ line, command }) => {
    const held = ofLines.get(line) ?? heldBy(line);
    ofLines.set(line, held);
    if (held.length === 0) return undefined;
    const words = searched(command);
    return held.find(
      ({ needles, ofAnyCommand }) =>
        ofAnyCommand || needles.some((needle) => words.includes(needle)),
    )?.rule;
  };
}

const startsQueued = (words: readonly string[], at: number): boolean =>
  nameOf(words[at]) === QUEUE_PROGRAM && words[at + 1] === QUEUE_VERB;

/** The queued form a command holds, those right behind it counted with it: its text, and the words it queues. */
function queuedIn(line: string, { words, starts }: SimpleCommand) {
  const first = words.findIndex((_, at) => startsQueued(words, at));
  let behind = first;
  while (startsQueued(words, behind)) {
    const end = words.indexOf(END_OF_OPTIONS, behind);
    if (end < 0) break;
    behind = end + 1;
  }
  if (behind === first) return undefined;
  const rest = words.slice(behind);
  // Up to the last `--`: what stands between it and the command belongs to the command.
  const text = line.slice(starts[first], (starts[behind - 1] ?? 0) + END_OF_OPTIONS.length);
  return { text, runs: rest.slice(commandStart(rest)) };
}

/**
 * The commands of a line as the rules are asked about them. What a queued form runs is asked about without the queued
 * forms, so that a command and its queued form are one same question. A command as written holds no fewer words than
 * that: none is told to be queued and then refused queued, so nothing loops.
 */
export function askedOf(line: string, commands: readonly SimpleCommand[]): LineCommand[] {
  const read = commands.map((command) => ({ command, form: queuedIn(line, command) }));
  // One removal for each form: the same words among the arguments of what it queues stay.
  const unqueued = (text: string) =>
    read.reduce((kept, { form }) => (form ? kept.replace(form.text, "") : kept), text);
  const whole = unqueued(line);
  return read.map(({ command, form }) => {
    const written = line.slice(command.from, command.to);
    const asked = { line, command: written };
    if (!form) return { command, asked };
    const queued = { runs: form.runs, asked: { line: whole, command: unqueued(written) } };
    return { command, asked, queued };
  });
}
