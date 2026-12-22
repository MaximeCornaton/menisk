import { Database, SQLiteError } from "bun:sqlite";
import { closeSync, mkdirSync, openSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { NoAnswer, Unsupported } from "./no-answer.ts";

/** Milliseconds a writer waits for the process that holds the database. */
export const WRITE_WAIT = 10_000;

/** How a database is opened to write: whether it is made where there is none, and how long it waits for a holder. */
export interface Making {
  create: boolean;
  /** Milliseconds to wait for the process that holds the database. */
  wait?: number;
}

/** One change that a database made by an older program lacks, applied where the schema is made. */
type Step = (db: Database) => void;

/**
 * What a database holds: the statements that make it, then the steps that bring one made before them up to date. A
 * column added after the first schema is a step, so that every database made from this has it, whatever its age. The
 * one exception is a table that an older program can still create after the steps ran: its writer adds the column
 * itself, at each write (the history of the queue).
 */
export interface Schema {
  create: string;
  steps: readonly Step[];
}

function made(db: Database, { create, steps }: Schema): void {
  db.run(create);
  for (const step of steps) step(db);
}

/**
 * Opens a local database to write in it, shared by several processes and readable by its owner only. Without
 * `create` it is a database that is there or none (`undefined`), and it makes neither the file nor its folder:
 * the same rule as the readers' (`opening`) says whether it was there, and a folder that cannot be written is
 * `Unsupported`, there or none. A queue is made by `menisk run`, no other command.
 */
export function openDatabase(path: string, schema: Schema): Database;
export function openDatabase(
  path: string,
  schema: Schema,
  making: Making,
  lookFor?: typeof fileIdOf,
): Database | undefined;
export function openDatabase(
  path: string,
  schema: Schema,
  making: Making = { create: true },
  lookFor: typeof fileIdOf = fileIdOf,
): Database | undefined {
  const attempt = () => openOnce(path, schema, making);
  if (making.create) {
    try {
      return attempt();
    } catch (error) {
      throw asMessage(error);
    }
  }
  return opening(path, lookFor, attempt);
}

/** One open of the file to write, which closes what it opened when it fails. */
function openOnce(path: string, schema: Schema, { create, wait = WRITE_WAIT }: Making): Database {
  let db: Database | undefined;
  try {
    if (create && path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const opened = new Database(path, { readwrite: true, create, strict: true });
    db = opened;
    opened.run(`pragma busy_timeout = ${Math.trunc(wait)}`);
    // Exclusive from the start: a lock that has to grow may fail at once instead of waiting, so the first two
    // jobs of a new machine could not both create the schema. The journal is the default one, a file beside the
    // database and not WAL: a reader holds a shared lock for the length of its transaction and a writer waits for it.
    opened.transaction(() => made(opened, schema)).exclusive();
    return opened;
  } catch (error) {
    db?.close();
    throw error;
  }
}

/** Code of a read-only open that met the journal of a write that never ended, which only a writer can roll back. */
const HOT_JOURNAL = "SQLITE_READONLY_ROLLBACK";

const isHotJournal = (error: unknown): boolean => codeOf(error) === HOT_JOURNAL;

/** What a repair runs: nothing, for the exclusive transaction that opens the file is what rolls the journal back. */
const NOTHING: Schema = { create: "select 1", steps: [] };

const HALFWAY =
  "a write to the queue stopped halfway: the next `menisk run` or `menisk status` repairs it";

/** How a half-written queue is repaired: the writer's open, which tests replace. */
type Repair = (path: string, schema: Schema, making: Making) => Database | undefined;

/**
 * Runs a read, and when it meets the journal of a write that died halfway (only a writer can roll that back, and a
 * reader meets it at its first read, however long it was open) repairs it as a writer does at its open, then reads
 * again: the existing file is opened for writing (never made) for `wait` milliseconds at most, and closed. No data
 * changes. When the repair meets a writer at work the queue is busy, which
 * whoever asks words; when it fails otherwise, or the journal is still there, the reader says so in one sentence,
 * with the cause.
 */
export function readRepairing<T>(
  path: string,
  wait: number,
  read: () => T,
  repairWith: Repair = openDatabase,
): T {
  try {
    return read();
  } catch (met) {
    if (!isHotJournal(met)) throw met;
  }
  try {
    repairWith(path, NOTHING, { create: false, wait })?.close();
  } catch (failed) {
    throw isBusy(failed) ? failed : new NoAnswer(HALFWAY, { cause: failed });
  }
  try {
    return read();
  } catch (again) {
    throw isHotJournal(again) ? new NoAnswer(HALFWAY, { cause: again }) : again;
  }
}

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
 * Says what stops the queue from being used: what makes it unusable for good is `Unsupported`. Any other error stays
 * as it is (a half-written queue is left to `readRepairing`).
 */
export function asMessage(error: unknown): unknown {
  return unusable(error) ? new Unsupported(`the queue cannot be used (${codeOf(error)})`) : error;
}

/**
 * Not busy, not deleted: this file or folder cannot be written, or is not a database, and will not be
 * the next time. Whoever asks goes on without the queue, as it does on a system it cannot read.
 */
function unusable(error: unknown): boolean {
  if (isDeleted(error) || isHotJournal(error)) return false;
  return /^(SQLITE_(READONLY|CANTOPEN|NOTADB|CORRUPT|PERM|AUTH|IOERR|FULL)|EACCES|EROFS|EPERM)/.test(
    codeOf(error),
  );
}

/**
 * Opens it to read only, and waits `wait` milliseconds for a writer at most. No queue is said by `undefined`: no
 * folder, no file, or one with nothing in it yet (the file exists a moment before its schema does). The file is
 * looked for first, and a file that is not there is not opened (`opening`). A folder or a file that cannot be
 * written is a queue that cannot be used, for good. A file that is there and cannot be opened is the same: it will
 * not be, the next time either.
 */
export function readDatabase(
  path: string,
  wait: number,
  /** How the file is looked for, before the open and after its failure: the one way both are seen. */
  lookFor: typeof fileIdOf = fileIdOf,
): Database | undefined {
  return opening(path, lookFor, () => readOnce(path, wait));
}

/** One open of the file to read only, which closes what it opened when it fails. */
function readOnce(path: string, wait: number): Database | undefined {
  let db: Database | undefined;
  try {
    db = new Database(path, { readonly: true, strict: true });
    if (statSync(path).size === 0) {
      db.close();
      return undefined;
    }
    db.run(`pragma busy_timeout = ${Math.trunc(wait)}`);
    return db;
  } catch (error) {
    db?.close();
    throw error;
  }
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
function opening(
  path: string,
  lookFor: typeof fileIdOf,
  open: () => Database | undefined,
): Database | undefined {
  try {
    proveFolderWritable(dirname(path));
  } catch (error) {
    if (codeOf(error) === "ENOENT") return undefined;
    throw asMessage(error);
  }
  const first = lookFor(path);
  if (first === undefined) return undefined;
  const attempt = () => {
    proveFileWritable(path);
    return open();
  };
  try {
    return attempt();
  } catch (error) {
    const replacedBy = afterFailure(error, path, first, lookFor);
    if (replacedBy === undefined) return undefined;
    try {
      return attempt();
    } catch (again) {
      if (afterFailure(again, path, replacedBy, lookFor) === undefined) return undefined;
      throw new NoAnswer("the queue keeps changing", { cause: again });
    }
  }
}

/**
 * What a failed open says, from the file that lay there before it: `undefined` for no queue, the id of the file that
 * replaced it when one did. The same file is a failure that is thrown, said by `asMessage`. The file is looked for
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
  if (found.is === "same file") throw asMessage(error);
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

/** A queue with nothing in it, held in memory: what a reader reads where no file lies. */
export function emptyDatabase(schema: Schema): Database {
  const db = new Database(":memory:", { strict: true });
  made(db, schema);
  return db;
}

/** The file of an open database is gone: said, so that whoever asked asks again once there is a queue to read. */
export function lostQueue(cause?: unknown): NoAnswer {
  return new NoAnswer("the queue was deleted", { cause });
}

/** Another process kept the database for longer than this one waits. */
export function isBusy(error: unknown): boolean {
  return codeOf(error).startsWith("SQLITE_BUSY");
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

/**
 * The file of an open database was deleted, said by SQLite. A writer is told at once, a reader when
 * macOS has told SQLite, a few milliseconds later. On Linux a transaction that only reads is told
 * nothing: `fileIdOf` tells.
 */
export function isDeleted(error: unknown): boolean {
  return ["SQLITE_READONLY_DBMOVED", "SQLITE_IOERR_VNODE"].includes(codeOf(error));
}

function codeOf(error: unknown): string {
  if (error instanceof SQLiteError) return error.code ?? "";
  return error instanceof Error && "code" in error ? String(error.code) : "";
}
