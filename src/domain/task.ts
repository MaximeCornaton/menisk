import type { NormalLine } from "./command-line.ts";
import { isList, parseJson } from "./json.ts";

/** Where a command runs. */
export interface Location {
  /** What all the worktrees of one repository share; undefined outside of a repository. */
  repository: string | undefined;
  /** Inside the repository, or the whole path outside of one. */
  folder: string;
}

/**
 * Names one command in one place, word by word: `tsc "a b"` is not `tsc a b`. The variables it is given come first, as
 * `env` writes them, and are not words of its own.
 */
export function taskOf(
  { assignments, words }: NormalLine,
  { repository, folder }: Location,
): string {
  return JSON.stringify([repository ?? null, folder, ...assignments, ...words]);
}

/** What a task lists before the command: the repository and the folder. */
const PLACE_FIELDS = 2;
/** The program stays in its place in a shape, and so do the fields before it. */
const KEPT_FIELDS = PLACE_FIELDS + 1;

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
  return JSON.stringify(
    fields.map((field, at) =>
      at >= KEPT_FIELDS && field !== null && PATH_WORD.test(field) ? null : field,
    ),
  );
}
