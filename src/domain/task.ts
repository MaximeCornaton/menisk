import type { NormalLine } from "./command-line.ts";
import type { Digest } from "./digest.ts";
import { isList, parseJson } from "./json.ts";
import { redact, redactAssignment } from "./redaction.ts";
import { ASSIGNMENT } from "./words.ts";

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

/**
 * Names one command in one place, word by word: `tsc "a b"` is not `tsc a b`. The variables it is given come first, as
 * `env` writes them, and are not words of its own. Each variable's value is hidden by its own parse, and so is
 * what a rule of `redact` finds in a word.
 */
export function taskOf(
  { assignments, words }: NormalLine,
  { repository, folder }: Location,
  digest: Digest,
): Task {
  const fields = [
    repository ?? null,
    folder,
    ...assignments.map((assignment) => redactAssignment(assignment, digest)),
    ...words.map((word) => redact(word, digest)),
  ];
  return { [NAMED]: true, text: JSON.stringify(fields) };
}

/** The line as it was written, its secrets hidden: what the history and the status show of a job. */
export function displayOf({ raw, assignments }: NormalLine, digest: Digest): ShownLine {
  const hidden = raw.map((word) =>
    assignments.includes(word) ? redactAssignment(word, digest) : redact(word, digest),
  );
  return { [SHOWN]: true, text: hidden.join(" ") };
}

/** What a task lists before the command: the repository and the folder. */
const PLACE_FIELDS = 2;

/** One word that names a path: a `/` in it, or a file extension. Never an option, never a quoted text. */
const PATH_WORD = /^(?!-)(?!.*\s)(?:.*\/|.*\.[A-Za-z]+$)/;

type Field = string | null;

const isFields = (value: unknown): value is Field[] =>
  isList(value) && value.every((field) => field === null || typeof field === "string");

function fieldsOf(task: string): Field[] | undefined {
  try {
    const fields = parseJson(task);
    return isFields(fields) ? fields : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The kind of a command: its task, with each word that names a path replaced by `null`, which no word is.
 * Where it runs, the program and every option stay, so `tsc a.ts b.ts` is the kind of `tsc c.ts d.ts` and
 * `eslint a.ts` is not the kind of `eslint a.ts b.ts`, and an inline script with a space in it never is the kind of another.
 * A text that is not a task is its own kind.
 */
export function shapeOf(task: string): string {
  const fields = fieldsOf(task);
  if (fields === undefined) return task;
  const kept = keptFields(fields);
  return JSON.stringify(
    fields.map((field, at) =>
      at >= kept && field !== null && PATH_WORD.test(field) ? null : field,
    ),
  );
}

/** The fields that stay in their place in a shape: where it runs, the variables it is given, and the program. */
function keptFields(fields: readonly Field[]): number {
  let kept = PLACE_FIELDS;
  while (ASSIGNMENT.test(fields[kept] ?? "")) kept++;
  return kept + 1;
}
