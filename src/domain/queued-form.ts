/**
 * The queued form of a command, `menisk run`, its options and the `--` that ends them: how it is found among the
 * words, and taken out of a line, so that the rules of a person are asked about what it queues.
 */
import type { Asked } from "./person-rules.ts";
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
const QUEUE_PROGRAM = "menisk";
const QUEUE_VERB = "run";
const END_OF_OPTIONS = "--";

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
