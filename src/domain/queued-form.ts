/**
 * The queued form of a command, `menisk run`, its options and the `--` that ends them: its words, how it is written
 * before a command, how it is found among the words, and taken out of a line, so that the rules of a person are asked
 * about what it queues.
 */
import type { Asked } from "./person-rules.ts";
import { MENISK } from "./project.ts";
import { commandStart, type SimpleCommand } from "./shell-line.ts";
import { nameOf } from "./words.ts";

/** One command of a line, ready to be asked about. */
interface LineCommand {
  command: SimpleCommand;
  asked: Asked;
  /** When it is written behind `menisk run`: the words of what it queues, asked about without the queued forms. */
  queued?: { runs: readonly string[]; asked: Asked };
}

/** The queued form: these two words, its options, and the `--` that ends them. */
export const QUEUE_VERB = "run";
export const QUEUE_COMMAND = `${MENISK} ${QUEUE_VERB}`;
const END_OF_OPTIONS = "--";

/**
 * What stands before a command to queue it, `program` being Menisk as its shell finds it, with the options of `run`
 * when it is given some.
 */
export const queuedCaller = (program: string, ...options: readonly string[]): string =>
  [program, QUEUE_VERB, ...options, END_OF_OPTIONS].join(" ");

/** Whether a line is already behind this caller, one of a person's own included. */
export const isBehind = (words: readonly string[], caller: string): boolean =>
  words.join(" ").startsWith(`${caller} `);

/** Whether a word names Menisk, wherever it is installed. */
export const isMenisk = (word?: string): boolean => nameOf(word) === MENISK;
/** The blanks behind it, which go with the form: a rule may hold what stands before it against the command. */
const BLANKS_BEHIND = /(?:[ \t]|\\\n)*/y;

const startsQueued = (words: readonly string[], at: number): boolean =>
  isMenisk(words[at]) && words[at + 1] === QUEUE_VERB;

/** Where a queued form stands in its line, `to` left out. */
interface Place {
  from: number;
  to: number;
}

/** The queued form a command holds, those right behind it counted with it: its place, and the words it queues. */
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
  BLANKS_BEHIND.lastIndex = (starts[behind - 1] ?? 0) + END_OF_OPTIONS.length;
  BLANKS_BEHIND.test(line);
  const place: Place = { from: starts[first] ?? 0, to: BLANKS_BEHIND.lastIndex };
  return { place, runs: rest.slice(commandStart(rest)) };
}

/**
 * A part of the line without the queued forms that start in it, each cut at its own place. `places` are in the order
 * of the line: the first one of the part is searched for, so that a long line is not read again for each command.
 */
function without(line: string, places: readonly Place[], { from, to }: Place): string {
  let [low, high] = [0, places.length];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if ((places[middle]?.from ?? to) < from) low = middle + 1;
    else high = middle;
  }
  let kept = "";
  let at = from;
  for (let next = low; ; next++) {
    const place = places[next];
    if (!place || place.from >= to) return kept + line.slice(at, to);
    // A form written inside another one, as in `$( )`, goes with it.
    kept += line.slice(at, place.from);
    at = Math.max(at, place.to);
  }
}

/**
 * The commands of a line as the rules are asked about them. What a queued form runs is asked about without the queued
 * forms, so that a command and its queued form are one same question. A command as written holds no fewer words than
 * that: none is told to be queued and then refused queued, so nothing loops with the caller of Menisk.
 */
export function askedOf(line: string, commands: readonly SimpleCommand[]): LineCommand[] {
  const read = commands.map((command) => ({ command, form: queuedIn(line, command) }));
  // One removal for each form: the same words among the arguments of what it queues stay.
  const places = read
    .flatMap(({ form }) => (form ? [form.place] : []))
    .sort((one, other) => one.from - other.from);
  const whole = without(line, places, { from: 0, to: line.length });
  return read.map(({ command, form }) => {
    const written = line.slice(command.from, command.to);
    const asked = { line, command: written };
    if (!form) return { command, asked };
    const queued = {
      runs: form.runs,
      asked: { line: whole, command: without(line, places, command) },
    };
    return { command, asked, queued };
  });
}
