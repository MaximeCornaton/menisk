import { Database, SQLiteError } from "bun:sqlite";
import { accessSync, constants, mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { NoAnswer, Unsupported } from "./no-answer.ts";

/** Opens a local database, shared by several processes and readable by its owner only. */
export function openDatabase(path: string, schema: string): Database {
  let db: Database | undefined;
  try {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    db = new Database(path, { strict: true });
    db.run("pragma busy_timeout = 10000");
    // Exclusive from the start: a lock that has to grow may fail at once instead of waiting, so the first two
    // jobs of a new machine could not both create the schema. The journal is the default one, a file beside the
    // database and not WAL: a reader holds a shared lock for the length of its transaction and a writer waits for it.
    db.transaction(() => db?.run(schema)).exclusive();
    return db;
  } catch (error) {
    db?.close();
    throw asUnsupported(error);
  }
}

/**
 * Opens a database that is there and never makes one: a file that is not there when it is opened (or was deleted
 * a moment after it was looked for) is `undefined`, never a new empty file. The schema is made as `openDatabase` does.
 */
export function openExistingDatabase(path: string, schema: string): Database | undefined {
  let db: Database | undefined;
  try {
    db = new Database(path, { readwrite: true, create: false, strict: true });
    db.run("pragma busy_timeout = 10000");
    db.transaction(() => db?.run(schema)).exclusive();
    return db;
  } catch (error) {
    db?.close();
    if (["ENOENT", "SQLITE_CANTOPEN"].includes(codeOf(error)) && fileIdOf(path) === undefined)
      return undefined;
    throw asUnsupported(error);
  }
}

/** Turns what makes the queue unusable for good into `Unsupported`; any other error stays as it is. */
export function asUnsupported(error: unknown): unknown {
  return unusable(error) ? new Unsupported(`the queue cannot be used (${codeOf(error)})`) : error;
}

/**
 * Not busy, not deleted: this file or folder cannot be written, or is not a database, and will not be
 * the next time. Whoever asks goes on without the queue, as it does on a system it cannot read.
 */
function unusable(error: unknown): boolean {
  if (isDeleted(error)) return false;
  return /^(SQLITE_(READONLY|CANTOPEN|NOTADB|CORRUPT|PERM|AUTH|IOERR|FULL)|EACCES|EROFS|EPERM)/.test(
    codeOf(error),
  );
}

/**
 * Opens it to read only, and waits `wait` milliseconds for a writer at most. No queue is said by `undefined`: no
 * file, or one with nothing in it yet (the file exists a moment before its schema does). SQLite says that no file
 * lies there as it opens (a read-only open does not make one), and the file is looked for only then, so that
 * nothing lies between the answer and the fact (`absence`). A file that is there and cannot be opened is another
 * matter: it will not be, the next time either.
 */
export function readDatabase(
  path: string,
  wait: number,
  /** How the file is looked for, before the open and after its failure: the one way both are seen. */
  lookFor: typeof fileIdOf = fileIdOf,
): Database | undefined {
  const existed = lookFor(path) !== undefined;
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
    if (["ENOENT", "SQLITE_CANTOPEN"].includes(codeOf(error))) {
      const found = absence(existed, lookFor(path) !== undefined);
      if (found === "no queue") return undefined;
      if (found === "just made") throw new NoAnswer("the queue was just made", { cause: error });
    }
    throw asUnsupported(error);
  }
}

/**
 * What an open that could not find its file means, from whether a file lay there before it and whether one lies
 * there now: none is no queue; one that was not there and is, was made while it opened, and is read again; one
 * that was there and cannot be opened is a file that will not open.
 */
export function absence(existed: boolean, exists: boolean): "no queue" | "just made" | "unusable" {
  if (!exists) return "no queue";
  return existed ? "unusable" : "just made";
}

/** A queue with nothing in it, held in memory: what a reader reads where no file lies. */
export function emptyDatabase(schema: string): Database {
  const db = new Database(":memory:", { strict: true });
  db.run(schema);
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
