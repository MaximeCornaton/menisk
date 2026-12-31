import { Database, type SQLQueryBindings } from "bun:sqlite";

/** Bun keeps 20 statements of `query` and prepares again one it let go. No bound: each text is prepared once. */
Database.MAX_QUERY_CACHE_SIZE = Number.POSITIVE_INFINITY;

/**
 * What can end a statement before its text ends: a semicolon, or a NUL, past which SQLite reads nothing. A text that
 * holds neither is one statement at most. One that holds either is refused wherever it stands, a literal included, whose
 * value is bound instead: telling where it stands would take a second statement prepared for every text, at each start.
 */
const MAY_END_A_STATEMENT = /[;\0]/;

/** A text that may hold more than one statement: of a script, only the first would be run, or its failures lost. */
export class NotOneStatement extends Error {}

/**
 * One open database, and the only way to a statement of it: each distinct text is prepared once, kept, and finalized
 * when the database is closed. The one holder of a `Database` of Bun.
 */
export class OpenDatabase {
  readonly #db: Database;
  /** Whether SQLite lets this connection write: it does until told otherwise. */
  #writes = true;

  /** `create` makes the file when there is none. */
  constructor(path: string, { create }: { create: boolean }) {
    this.#db = new Database(path, { readwrite: true, create, strict: true });
  }

  query<Row = unknown, Bindings extends SQLQueryBindings | SQLQueryBindings[] = SQLQueryBindings[]>(
    sql: string,
  ) {
    if (MAY_END_A_STATEMENT.test(sql)) throw new NotOneStatement(`not one statement: ${sql}`);
    return this.#db.query<Row, Bindings>(sql);
  }

  run(sql: string) {
    return this.query(sql).run();
  }

  /**
   * How long the next lock is waited for. Its text differs with every number of milliseconds, so it is run without
   * being kept.
   */
  waitUpTo(milliseconds: number): void {
    this.#db.run(`pragma busy_timeout = ${Math.trunc(milliseconds)}`);
  }

  /**
   * Whether SQLite itself refuses every write of this connection. The pragma acts as it is prepared and makes every
   * kept statement be prepared again, so it is run without being kept, and only when it changes.
   */
  allowWrites(allowed: boolean): void {
    if (allowed === this.#writes) return;
    this.#db.run(`pragma query_only = ${allowed ? "off" : "on"}`);
    this.#writes = allowed;
  }

  get inTransaction(): boolean {
    return this.#db.inTransaction;
  }

  /**
   * Lets the file go: every statement made here is kept, so finalized now. Never the form of `close` that throws: it is
   * closed while an error or the end of a command is in progress, and would take its place.
   */
  close(): void {
    this.#db.close();
  }
}
