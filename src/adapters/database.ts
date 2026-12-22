import { Database, SQLiteError } from "bun:sqlite";
import { accessSync, constants, mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { NoAnswer, Unsupported } from "./no-answer.ts";

/** Milliseconds a writer waits for the process that holds the database. */
const WRITE_WAIT = 10_000;

/** How a database is opened to write: whether it is made where there is none, and how long it waits for a holder. */
interface Making {
  create: boolean;
  /** Milliseconds to wait for the process that holds the database. */
  wait?: number;
}

/** One change that a database made by an older program lacks, applied where the schema is made. */
type Step = (db: Database) => void;

/**
 * What a database holds: the statements that make it, then the steps that bring one made before them up to date. A
 * column added after the first schema is a step only, so that every database made from this has it, whatever its age.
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
 * the same rule as the readers' (`absence`) says whether it was there. A queue is made by `menisk run`, no other command.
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
 * file, or one with nothing in it yet (the file exists a moment before its schema does). SQLite says that no file
 * lies there as it opens (a read-only open does not make one), and the file is looked for only then, so that
 * nothing lies between the answer and the fact (`absence`). A file made while it opened is opened again, once, as
 * a file that was there. A file that is there and cannot be opened is another matter: it will not be, the next time
 * either.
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
    // A folder that cannot be written is one where no job can be queued: nothing to read there.
    accessSync(dirname(path), constants.W_OK);
    db = new Database(path, { readonly: true, strict: true });
    accessSync(path, constants.W_OK);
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
 * The one home of the rule for an open that can find no file: the file is looked for before the open, and only
 * after its failure (`absenceOf`). A file made while it opened is opened again, once, as a file that was there; at
 * most two attempts are written here, and the second one that meets a file made meanwhile fails as unusable.
 */
function opening(
  path: string,
  lookFor: typeof fileIdOf,
  attempt: () => Database | undefined,
): Database | undefined {
  const before = lookFor(path) !== undefined;
  try {
    return attempt();
  } catch (error) {
    const found = absenceOf(error, path, before, lookFor);
    if (found !== "just made") return lacking(found, error);
  }
  try {
    return attempt();
  } catch (error) {
    return lacking(absenceOf(error, path, true, lookFor), error);
  }
}

/** What an open that failed with no attempt left says: no queue is `undefined`, anything else is thrown. */
function lacking(found: Absence | undefined, error: unknown): undefined {
  if (found === "no queue") return undefined;
  throw asMessage(error);
}

/** What an open that could not find its file means (see `absence`). */
type Absence = "no queue" | "just made" | "unusable";

/**
 * What an open that failed says of its file, `undefined` for a failure of another kind (left to the caller). SQLite
 * and the system say that no file lies there as the open fails, and the file is looked for only then, so that
 * nothing lies between the answer and the fact.
 */
function absenceOf(
  error: unknown,
  path: string,
  existed: boolean,
  lookFor: typeof fileIdOf,
): Absence | undefined {
  if (!["ENOENT", "SQLITE_CANTOPEN"].includes(codeOf(error))) return undefined;
  return absence(existed, lookFor(path) !== undefined);
}

/**
 * What an open that could not find its file means, from whether a file lay there before it and whether one lies
 * there now: none is no queue; one that was not there and is, was made while it opened, and `opening` runs the
 * open again as an open of a file that was there; one that was there and cannot be opened is a file that will not
 * open.
 */
export function absence(existed: boolean, exists: boolean): Absence {
  if (!exists) return "no queue";
  return existed ? "unusable" : "just made";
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

/** Which file lies at this path now, undefined when none does: another one after a delete and a create. */
export function fileIdOf(path: string): string | undefined {
  try {
    return String(statSync(path, { bigint: true }).ino);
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
