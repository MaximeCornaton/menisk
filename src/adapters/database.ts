import { closeSync, openSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isFileSystemError } from "./file-system-error.ts";
import { NoAnswer, Unsupported } from "./no-answer.ts";

/**
 * The file a folder is tried with, named by the process that tries it: every reader of the queue makes one, and two
 * processes that meet on one name would make and remove the same file under each other (a refused open on Windows).
 */
export const probeName = (pid: number): string => `.menisk-probe-${pid}`;

/**
 * Whether the system lets this program write in a folder: a file is made in it and removed, which is what SQLite
 * does when it opens a queue (its journal). The permission bits say nothing of an access control list (Windows), a
 * read-only mount or a quota, so they are not asked. Throws what the system says, `ENOENT` included.
 *
 * The file is written, not opened: on windows-latest `openSync(path, "w")` made a file in a folder whose list
 * denies it, but only in the process that had made the folder itself (`mkdirSync`, `mkdtempSync`), as a test does;
 * a fresh process was refused (EPERM), and `writeFileSync` was refused in both. Why the open is let through is not
 * known, so nothing here relies on it.
 */
function proveFolderWritable(folder: string): void {
  const probe = join(folder, probeName(process.pid));
  writeFileSync(probe, "");
  // The file is this process's own: it is gone, or it is removed now.
  rmSync(probe, { force: true });
}

/** A file is tried by opening it for writing, which never makes one. */
function proveFileWritable(file: string): void {
  closeSync(openSync(file, "r+"));
}

/**
 * The one home of the rule for an open of a file that may not be there. A folder that cannot be written is one
 * where no job can be queued: it is checked first, and is a queue that cannot be used (no folder is no queue). Then
 * the file is looked for, and none is no queue: it is not opened, because SQLite opens a file read and write, and
 * when that fails tries again read only, so a file made between its two tries gives a connection that can never
 * write. A file that cannot be written is checked before each attempt, for the same reason. After any failure
 * the file is looked for again, and its id decides: gone is no queue, the same file is a failure to say as it is,
 * another file in its place is opened again, once. At most two attempts are written here; a file that changes
 * again is `NoAnswer`, which whoever asks asks again.
 */
export function opening<T>(
  path: string,
  lookFor: typeof fileIdOf,
  /** One open of the file, told the id of the file that lay there before it, so that it can tell one that moved under it. */
  open: (seen: string) => T | undefined,
  /** What the database is called, for the sentences said here. */
  noun: string,
): T | undefined {
  try {
    proveFolderWritable(dirname(path));
  } catch (error) {
    // No folder is no queue: the command that makes the queue makes the folder.
    if (codeOf(error) === "ENOENT") return undefined;
    throw unusable(noun, error);
  }
  const first = lookFor(path);
  if (first === undefined) return undefined;
  const attempt = (seen: string) => {
    try {
      proveFileWritable(path);
    } catch (error) {
      throw unusable(noun, error);
    }
    return open(seen);
  };
  try {
    return attempt(first);
  } catch (error) {
    const replacedBy = afterFailure(error, path, first, lookFor);
    if (replacedBy === undefined) return undefined;
    try {
      return attempt(replacedBy);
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

/** The one sentence of a database or a folder that cannot be used, with the code of what was met. */
export const unusable = (noun: string, cause: unknown): Unsupported =>
  new Unsupported(`${noun} cannot be used (${codeOf(cause)})`, { cause });
