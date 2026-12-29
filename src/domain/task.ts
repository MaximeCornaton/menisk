import { isFedByWrapper, NormalLine } from "./command-line.ts";
import { isList, parseJson } from "./json.ts";
import { type HiddenLine, holdsHidden } from "./redaction.ts";
import { kindOf } from "./tool-reading.ts";

/** Where a command runs. */
export interface Location {
  /** What all the worktrees of one repository share; undefined outside of a repository. */
  repository: string | undefined;
  /** Inside the repository, or the whole path outside of one. */
  folder: string;
}

/** The brand of a `Task`: only `taskOf` holds this key, so a text read from anywhere is never taken for one. */
const NAMED: unique symbol = Symbol("task");
/** The brand of a `ShownLine`: only `displayOf` holds it. */
const SHOWN: unique symbol = Symbol("shown");

/** A command named for the store: its words have no secret in them. The only task a store is given. */
export interface Task {
  readonly [NAMED]: true;
  readonly text: string;
}

/** A command as a person reads it in the history and the status: its secrets are hidden. The only line a store is given. */
export interface ShownLine {
  readonly [SHOWN]: true;
  readonly text: string;
}

const textOf = (
  repository: string | null,
  folder: string,
  words: readonly (string | null)[],
): string => JSON.stringify([repository, folder, ...words]);

/**
 * Names one command in one place: the line as written, word by word (`tsc "a b"` is not `tsc a b`), its wrappers
 * included, since none is known to change nothing. It is made of a line whose secrets are hidden, and of nothing else.
 */
export function taskOf({ raw }: HiddenLine, { repository, folder }: Location): Task {
  return { [NAMED]: true, text: textOf(repository ?? null, folder, raw) };
}

/** The line as it was written, its secrets hidden: what the history and the status show of a job. */
export function displayOf({ raw }: HiddenLine): ShownLine {
  return { [SHOWN]: true, text: raw.join(" ") };
}

/** One word that names a path: a `/` in it, or a file extension. Never an option, never a quoted text. */
const PATH_WORD = /^(?!-)(?!.*\s)(?:.*\/|.*\.[A-Za-z]+$)/;

/** A word with a hidden value in it is not told by what is left of it: it never stands for any path. */
const namesAPath = (word: string): boolean => PATH_WORD.test(word) && !holdsHidden(word);

const isText = (value: unknown): value is string => typeof value === "string";

/** What the text of a task says: its place, and the reading of its line. Undefined for a text that is none. */
function readTask(task: string) {
  let fields: unknown;
  try {
    fields = parseJson(task);
  } catch {
    return undefined;
  }
  if (!isList(fields)) return undefined;
  const [repository, folder, ...words] = fields;
  if (!(repository === null || isText(repository)) || !isText(folder) || !words.every(isText))
    return undefined;
  return { repository, folder, line: NormalLine.of(words) };
}

/**
 * The kind of a command, a guess that only sets a first figure: where it runs, the variables, the program and the
 * arguments of the command behind its wrappers, each argument that names a path replaced by `null`, which no word is.
 * So `tsc a.ts b.ts` is the kind of `nice tsc c.ts d.ts`, `eslint a.ts` is not the kind of `eslint a.ts b.ts`, and an
 * inline script with a space in it never is the kind of another. For a tool whose class the table says, only the values
 * that filter by name are replaced, and a path stays (`kindOf`). A wrapper that makes it another command keeps its words. A command that its wrapper feeds,
 * one inside a word of such a wrapper, and a text that is not a task, are their own kind.
 */
export function shapeOf(task: string): string {
  const read = readTask(task);
  if (!read || isFedByWrapper(read.line)) return task;
  const { repository, folder, line } = read;
  const { raw, words, assignments, otherCommand, span } = line;
  if (otherCommand && !span) return task;
  const before = otherCommand ? raw.slice(0, raw.length - words.length) : [];
  const kind = kindOf(words) ?? words.map((word, at) => (at > 0 && namesAPath(word) ? null : word));
  return textOf(repository, folder, [...before, ...assignments, ...kind]);
}

/** Whether the kind of a command may set its figure under its rule: its class is the one its tool gives. */
export function kindDecides(task: string): boolean {
  const read = readTask(task);
  return read !== undefined && kindOf(read.line.words) !== undefined;
}

/**
 * The task of the plain command behind the wrappers of a task, whose measured memory a guess may take, never its pass.
 * None for a command with no wrapper, one given a variable, one that its wrapper feeds or makes another command.
 */
export function plainOf(task: string): string | undefined {
  const read = readTask(task);
  if (!read) return undefined;
  const { repository, folder, line } = read;
  const { assignments, otherCommand } = line;
  if (!hasWrapper(line) || assignments.length > 0 || otherCommand || isFedByWrapper(line))
    return undefined;
  return textOf(repository, folder, line.words);
}

const hasWrapper = ({ words, raw }: NormalLine): boolean => words !== raw;

/** Whether the command of a task stands behind a wrapper, which an older menisk took for the command itself. */
export function isWrapped(task: string): boolean {
  const read = readTask(task);
  return read !== undefined && hasWrapper(read.line);
}
