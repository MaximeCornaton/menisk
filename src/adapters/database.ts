import { statSync } from "node:fs";
import { dirname } from "node:path";
import type { System } from "../domain/system.ts";
import { firstOf, reasonOf, type WriteVerdict } from "../domain/write-verdict.ts";
import { isFileSystemError } from "./file-system-error.ts";
import { NoAnswer, Unsupported } from "./no-answer.ts";

/** What a connection asks of the system about a path it cannot write. */
export type WriteAsk = Pick<System, "writeVerdict">;

/** What stops a write of the database at this path: SQLite makes its journal beside it, so the folder is asked too. */
export function verdictAt(system: WriteAsk, path: string): WriteVerdict {
  return firstOf([system.writeVerdict(dirname(path)), system.writeVerdict(path)]);
}

/**
 * The one rule before the act: a file or folder that the system refuses to have written is a database that cannot be
 * used, even to read (a held file is read, and a path that is not there says nothing). So is a folder that cannot be
 * reached (see `reach`).
 */
export function refusal(system: WriteAsk, path: string, noun: string): void {
  if (verdictAt(system, path) === "refused") throw unusable(noun, "refused", undefined);
  reach(dirname(path), noun);
}

/**
 * A folder that is not there is no database. One that cannot be reached for any other reason (a link that goes round or
 * through a file) is a database that cannot be used, never an empty one.
 */
function reach(folder: string, noun: string): void {
  try {
    statSync(folder);
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw unusable(noun, "unknown", error);
  }
}

/**
 * The one home of the rule for an open of a file that may not be there. What cannot be written is refused first
 * (`refuse`), then the file is looked for, and none is no queue: it is not opened, because SQLite opens a file read
 * and write, and when that fails tries again read only, so a file made between its two tries gives a connection that
 * can never write. After any failure the file is looked for again, and its id decides: gone is no queue, the same file
 * is a failure to say as it is, another file in its place is refused or opened again, once. At most two attempts are
 * written here; a file that changes again is `NoAnswer`, which whoever asks asks again.
 */
export function opening<T>(
  path: string,
  lookFor: typeof fileIdOf,
  refuse: () => void,
  /** One open of the file, told the id of the file that lay there before it, so that it can tell one that moved under it. */
  open: (seen: string) => T | undefined,
  /** What the database is called, for the sentence said here. */
  noun: string,
): T | undefined {
  refuse();
  const first = lookFor(path);
  if (first === undefined) return undefined;
  try {
    return open(first);
  } catch (error) {
    const replacedBy = afterFailure(error, path, first, lookFor);
    if (replacedBy === undefined) return undefined;
    refuse();
    try {
      return open(replacedBy);
    } catch (again) {
      if (afterFailure(again, path, replacedBy, lookFor) === undefined) return undefined;
      throw new NoAnswer(`${noun} keeps changing`, { cause: again });
    }
  }
}

/**
 * What a failed open says, from the file that lay there before it: `undefined` for no queue, the id of the file that
 * replaced it when one did. The same file is a failure that is thrown, left to whoever catches it. The file is looked for
 * only after the failure, so that nothing lies between the answer and the fact.
 */
function afterFailure(
  error: unknown,
  path: string,
  before: string,
  lookFor: typeof fileIdOf,
): string | undefined {
  const found = absence(before, lookFor(path));
  if (found.is === "no queue") return undefined;
  if (found.is === "same file") throw error;
  return found.by;
}

/** What a failed open means (see `absence`): `by` is the id of the file made in its place. */
type Absence = { is: "no queue" } | { is: "same file" } | { is: "replaced"; by: string };

/**
 * What a failed open means, from the id of the file that lay there before it and of the one that lies there now
 * (`fileIdOf`): none is no queue; another one was made in its place while it opened; the same one is a file that
 * fails to open, the next time either.
 */
export function absence(before: string, after: string | undefined): Absence {
  if (after === undefined) return { is: "no queue" };
  return after === before ? { is: "same file" } : { is: "replaced", by: after };
}

export type Primary =
  "PERM" | "BUSY" | "READONLY" | "IOERR" | "CORRUPT" | "FULL" | "CANTOPEN" | "AUTH" | "NOTADB";

/** The primary result codes of SQLite that a rule reads, by their number (sqlite3.h). */
const PRIMARY: ReadonlyMap<number, Primary> = new Map([
  [3, "PERM"],
  [5, "BUSY"],
  [8, "READONLY"],
  [10, "IOERR"],
  [11, "CORRUPT"],
  [13, "FULL"],
  [14, "CANTOPEN"],
  [23, "AUTH"],
  [26, "NOTADB"],
]);

/** The bits of a result code that say its primary one; the others say which case of it. */
const PRIMARY_MASK = 0xff;

/**
 * The number of the result code of an error of SQLite, extended; undefined for any other error. A system error has a
 * number too (libuv's, on Windows, meets those of SQLite under the mask), so the name of the error decides.
 */
function resultOf(error: unknown): number | undefined {
  if (!(error instanceof Error) || error.name !== "SQLiteError") return undefined;
  return "errno" in error && typeof error.errno === "number" ? error.errno : undefined;
}

/**
 * What kind of failure an error of SQLite is: read from its number, never from its text. Undefined for an error that is
 * not SQLite's, and for a kind that no rule reads.
 */
export function primaryOf(error: unknown): Primary | undefined {
  const result = resultOf(error);
  return result === undefined ? undefined : PRIMARY.get(result & PRIMARY_MASK);
}

/** Another process kept the database for longer than this one waits. */
export function isBusy(error: unknown): boolean {
  return primaryOf(error) === "BUSY";
}

/** What tells one file from another: the device and inode, and the birth time that tells a reused inode. */
interface Identity {
  dev: bigint;
  ino: bigint;
  /** Nanoseconds; 0 where the system keeps no birth time, and the id then holds the inode alone. */
  birthtimeNs: bigint;
}

/** The id of a file, from what tells it from every other that lay at the same path. */
export function idOf({ dev, ino, birthtimeNs }: Identity): string {
  return `${dev}:${ino}:${birthtimeNs}`;
}

/** Which file lies at this path now, undefined when none does: another one after a delete and a create. */
export function fileIdOf(path: string): string | undefined {
  try {
    return idOf(statSync(path, { bigint: true }));
  } catch {
    return undefined;
  }
}

/** The result codes that say the file is deleted: `SQLITE_READONLY_DBMOVED` and `SQLITE_IOERR_VNODE`. */
const DELETED: readonly number[] = [8 | (4 << 8), 10 | (27 << 8)];

/**
 * The file of an open database was deleted, said by SQLite. A writer is told at once, a reader when
 * macOS has told SQLite, a few milliseconds later. On Linux a transaction that only reads is told
 * nothing: `fileIdOf` tells.
 */
export function isDeleted(error: unknown): boolean {
  const result = resultOf(error);
  return result !== undefined && DELETED.includes(result);
}

/** The code of an error of SQLite or of the system, empty for any other. */
export function codeOf(error: unknown): string {
  return isFileSystemError(error) ? error.code : "";
}

/**
 * The one sentence of a database or a folder that cannot be used: why, when the system said it, else the code of what
 * was met.
 */
export function unusable(noun: string, verdict: WriteVerdict, cause: unknown): Unsupported {
  const reason = reasonOf(verdict);
  const why = reason === undefined ? ` (${codeOf(cause)})` : `: ${reason}`;
  return new Unsupported(`${noun} cannot be used${why}`, { cause });
}
