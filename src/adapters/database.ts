import { Database, SQLiteError } from "bun:sqlite";
import { mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";

/** Opens a local database, shared by several processes and readable by its owner only. */
export function openDatabase(path: string, schema: string): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new Database(path, { strict: true });
  db.run("pragma busy_timeout = 10000");
  // Exclusive from the start: a lock that has to grow may fail at once instead of waiting. The switch
  // to the WAL journal is such a lock, so the first two jobs of a new machine could not both open it.
  db.transaction(() => db.run(schema)).exclusive();
  return db;
}

/** Opens it to read only: the file must exist, and nobody waits long for an answer. */
export function readDatabase(path: string): Database {
  const db = new Database(path, { readonly: true, strict: true });
  db.run("pragma busy_timeout = 50");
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
  return error instanceof SQLiteError ? (error.code ?? "") : "";
}
