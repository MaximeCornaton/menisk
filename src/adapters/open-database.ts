import { Database, type SQLQueryBindings } from "bun:sqlite";

/**
 * Bun keeps 20 statements of `query`, and `close` finalizes only those: with one more alive, SQLite keeps the file
 * open until a garbage collection. No bound, so that every statement is kept and finalized by the close.
 */
Database.MAX_QUERY_CACHE_SIZE = Number.POSITIVE_INFINITY;

/**
 * A comment put after a text to look at it, on its own line. SQLite reads of a text its first statement only: the
 * comment is part of it when nothing ends that statement before, so when the text is one statement with no semicolon.
 * A text is never run with it: SQLite keeps in the schema the text of an `alter table`, and the comment would cut it.
 */
const END_OF_TEXT = "--end";

/** A text that is not exactly one statement: of a script, only the first would be run, or its failures lost. */
export class NotOneStatement extends Error {}

/**
 * One open database, and the only way to a statement of it: each distinct text is checked and prepared once, kept, and
 * finalized when the database is closed. The one holder of a `Database` of Bun.
 */
export class OpenDatabase {
  readonly #db: Database;
  /** Whether SQLite lets this connection write: it does until told otherwise. */
  #writes = true;
  /** The texts found to be one statement. */
  readonly #checked = new Set<string>();

  /** `create` makes the file when there is none. */
  constructor(path: string, { create }: { create: boolean }) {
    this.#db = new Database(path, { readwrite: true, create, strict: true });
  }

  query<Row = unknown, Bindings extends SQLQueryBindings | SQLQueryBindings[] = SQLQueryBindings[]>(
    sql: string,
  ) {
    this.#check(sql);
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

  /** Each distinct text is looked at once, on a statement of its own that is finalized at once. */
  #check(sql: string): void {
    if (this.#checked.has(sql)) return;
    const look = this.#db.prepare(`${sql}\n${END_OF_TEXT}`);
    const whole = look.toString().endsWith(END_OF_TEXT);
    look.finalize();
    if (!whole) throw new NotOneStatement(`not one statement: ${sql}`);
    this.#checked.add(sql);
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
