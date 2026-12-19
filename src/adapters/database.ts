import { Database, SQLiteError } from "bun:sqlite";
import { accessSync, constants, mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { Unsupported } from "./no-answer.ts";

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

/** Turns what makes the queue unusable for good into `Unsupported`; any other error stays as it is. */
export function asUnsupported(error: unknown): unknown {
  return unusable(error) ? new Unsupported(`the queue cannot be used (${codeOf(error)})`) : error;
}

/** No history to read yet, but none can be written either: the first `menisk run` would fail. */
export function refuseUnwritable(path: string): void {
  try {
    accessSync(dirname(path), constants.W_OK);
  } catch (error) {
    if (codeOf(error) === "ENOENT") return; // a new machine: the first run makes the folder
    throw asUnsupported(error);
  }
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

/** Opens it to read only: the file must exist, and it waits `wait` milliseconds for a writer at most. */
export function readDatabase(path: string, wait: number): Database {
  try {
    // A folder that cannot be written is one where no job can be queued: nothing to read there.
    accessSync(dirname(path), constants.W_OK);
    accessSync(path, constants.W_OK);
    const db = new Database(path, { readonly: true, strict: true });
    db.run(`pragma busy_timeout = ${Math.trunc(wait)}`);
    return db;
  } catch (error) {
    throw asUnsupported(error);
  }
}

/** A queue with nothing in it, held in memory: what a reader reads where no file lies. */
export function emptyDatabase(schema: string): Database {
  const db = new Database(":memory:", { strict: true });
  db.run(schema);
  return db;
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
