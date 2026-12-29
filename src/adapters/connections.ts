import { statSync } from "node:fs";
import { type Attempt, LockBusy } from "../domain/acts.ts";
import { codeOf, fileIdOf, isBusy, isDeleted, opening, unusable } from "./database.ts";
import { Busy, FileGone, NoAnswer, Unsupported } from "./no-answer.ts";
import { OpenDatabase } from "./open-database.ts";
import { makePrivateFolderOf } from "./private-file.ts";

/** The path SQLite gives to a database that lives in memory and is never a file. */
const MEMORY = ":memory:";

/**
 * What the work of an act holds of the database, and nothing more: statements, and the run of one. It has no way
 * to begin or end a transaction, to open or close anything, or to wait: those are the connection's, and the act's.
 */
export type Handle = Pick<OpenDatabase, "query" | "run">;

/** One change that a database made by an older program lacks, applied where the schema is made. */
export type Step = (db: Handle) => void;

/**
 * SQL statements, one in each string. A text of several is never run: `run` goes on after a statement that fails and
 * says how the last one ended, so the failure of an earlier one is lost and the act commits.
 */
export type Statements = readonly string[];

/** The one way several statements are run: one by one, so that the first that fails is thrown. */
export function runEach(db: Pick<Handle, "run">, statements: Statements): void {
  for (const statement of statements) db.run(statement);
}

/**
 * What a database holds: the statements that make it, then the steps that bring one made before them up to date. A
 * column added after the first schema is a step, so that every database made from this has it, whatever its age. The
 * one exception is a table that an older program can still create after the steps ran: its writer adds the column
 * itself, at each write (the history of the queue).
 */
export interface Schema {
  create: Statements;
  steps: readonly Step[];
}

function made(db: Handle, { create, steps }: Schema): void {
  runEach(db, create);
  for (const step of steps) step(db);
}

/** A queue with nothing in it, held in memory: what a connection reads where no file lies. */
function emptyDatabase(schema: Schema): OpenDatabase {
  const db = new OpenDatabase(MEMORY, { create: true });
  made(db, schema);
  return db;
}

/**
 * SQLite said busy where no lock is being taken (the open, the work of an act, its commit). Waiting cannot help: the
 * act did not wait for anything, so it is a failure that stays what it is, never retried and never charged.
 */
export class StrayBusy extends Error {}

/** A second connection to a file that this process already holds one to. */
export class AlreadyOpen extends Error {}

/** A connection that was closed is used. */
export class Closed extends Error {}

/** An act begins inside another: a transaction never holds another. */
export class Nested extends Error {}

/** A statement is made outside the act that is its only place. */
export class NoAct extends Error {}

/** A write is made by an act that asked only to read, or a connection that only reads is asked for a write act. */
export class NotWriting extends Error {}

/** Codes of SQLite for a database that cannot be used, for good: another path would be another answer, this one will not change. */
const UNUSABLE = /^SQLITE_(READONLY|CANTOPEN|NOTADB|CORRUPT|PERM|AUTH|IOERR|FULL)/;

/** The folder of a database, made if there is none. Whatever refuses it, there is no database to be had there. */
function makeFolder(path: string, noun: string): void {
  try {
    makePrivateFolderOf(path);
  } catch (error) {
    throw unusable(noun, error);
  }
}

/** What was already told as a fact: told again, it is left as it is, so that each step of an act may tell what it meets. */
const isTold = (error: unknown): boolean =>
  error instanceof LockBusy ||
  error instanceof StrayBusy ||
  error instanceof FileGone ||
  error instanceof Unsupported;

/** Where in an act an error was met: while taking the lock (the only wait there is), or in any other step. */
export type Phase = "acquire" | "other";

/**
 * What an error of the database says, as a fact the program decides on: a lock held for too long
 * is `LockBusy` (met while acquiring it, the one busy that is waited for again), a busy met in any other phase is
 * `StrayBusy`, a file that is gone is `FileGone`, a database or folder that cannot be used is `Unusable`. The one
 * place that reads a code of SQLite, and the one rule of which busy is retried; what is already told, or is no error
 * of SQLite, is left as it is. What the system refuses is told where the connection asks it: the folder, the access.
 */
export function failureOf(error: unknown, phase: Phase, noun: string): unknown {
  if (isTold(error)) return error;
  if (isBusy(error)) {
    return phase === "acquire"
      ? new LockBusy("the lock is held by another process", { cause: error })
      : new StrayBusy(`${noun} said busy where no lock was taken`, { cause: error });
  }
  if (isDeleted(error)) return new FileGone("the file is gone", { cause: error });
  return UNUSABLE.test(codeOf(error)) ? unusable(noun, error) : error;
}

/**
 * How a connection is used, and what an act asks for. A `write` connection makes the schema and takes both acts, a
 * `read` one takes read acts only and makes nothing. A `read` act holds a shared lock and writes nothing, a `write` act
 * holds the exclusive one.
 */
export type Mode = "read" | "write";

/** Whether a busy database is said as the fact alone, or with the advice to ask again: who is told decides. */
export type BusyAdvice = "none" | "try again";

/** What a connection is for. */
export interface Place {
  /** What the database is called in every sentence about it: "the queue". */
  noun: string;
  mode: Mode;
  busy: BusyAdvice;
  schema: Schema;
  /** The file and its folder are made when there are none: for the queue, only what keeps a job or a choice in it says it. */
  create: boolean;
}

/** The files this process holds a connection to, by id: the owner of the rule that a file has one connection. */
class Claims {
  readonly #held = new Set<string>();

  claim(file: string): void {
    if (this.#held.has(file)) throw new AlreadyOpen("this process already holds this file");
    this.#held.add(file);
  }

  free(file: string): void {
    this.#held.delete(file);
  }
}

/** What a file's size says of a file that exists a moment before its schema does. */
const isEmptyFile = (path: string): boolean => statSync(path).size === 0;

/**
 * One file of the queue, held by one process through one object. It connects when its first act begins, and runs
 * every act as one transaction: `write` is exclusive; `read` begins deferred and takes its first lock at once
 * (`select count(*) from sqlite_master`), so that the time it waits is the time of that read. A connection that writes
 * makes the schema once: until it has, every act is exclusive, whatever was asked, so that no reading meets a queue
 * without its tables (a file deleted and made again). Where no file lies it works on an empty queue in memory, and
 * looks again at each act.
 */
export class Connection {
  readonly #path: string;
  readonly #place: Place;
  readonly #claims: Claims;
  readonly #lookFor: typeof fileIdOf;
  #db: OpenDatabase | undefined;
  /** The id of the file that `#db` is open on, undefined for the empty queue in memory. */
  #file: string | undefined;
  #made = false;
  #handle: Handle | undefined;
  #closed = false;

  constructor(path: string, place: Place, claims: Claims, lookFor: typeof fileIdOf) {
    this.#path = path;
    this.#place = place;
    this.#claims = claims;
    this.#lookFor = lookFor;
  }

  /** What the work of the act in progress runs its statements on. */
  get handle(): Handle {
    if (this.#handle === undefined) throw new NoAct("a statement is made outside an act");
    return this.#handle;
  }

  /** Whether a file lies where the connection looked: it is opened to say so, with no lock beyond the open. */
  hasFile(): boolean {
    if (this.#handle !== undefined) throw new Nested("the file is looked for inside an act");
    return this.#told(() => {
      this.#ready();
      return this.#file !== undefined;
    });
  }

  /** An act that only reads, under a shared lock. */
  read<T>(attempt: Attempt, work: () => T): T {
    return this.#act("read", attempt, work);
  }

  /** An act that may write, under the exclusive lock. */
  write<T>(attempt: Attempt, work: () => T): T {
    if (this.#place.mode === "read")
      throw new NotWriting("a connection that reads is asked to write");
    return this.#act("write", attempt, work);
  }

  /**
   * One act: the lock is taken within what `attempt` allows, `work` runs on the handle, and everything is committed,
   * or rolled back when anything fails. SQLite itself refuses the writes of an act that asked to read, whatever store
   * and statement make them. The empty queue in memory has no lock: its transaction begins without the
   * attempt, which is charged nothing and sees nothing.
   */
  #act<T>(asked: Mode, attempt: Attempt, work: () => T): T {
    if (this.#handle !== undefined) throw new Nested("an act begins inside another");
    return this.#told(() => {
      const db = this.#ready();
      const makes = this.#place.mode === "write" && !this.#made;
      const lock = makes ? "write" : asked;
      const begin = () => this.#acquire(db, lock, attempt.wait);
      db.allowWrites(lock === "write");
      if (this.#file === undefined) begin();
      else attempt.acquire(begin);
      this.#handle = db;
      try {
        if (makes) made(db, this.#place.schema);
        db.allowWrites(asked === "write");
        const result = asked === "read" ? onlyReading(work) : work();
        db.run("commit");
        // Only what is committed is made: an act that failed left the file as it found it.
        if (makes) this.#made = true;
        return result;
      } catch (error) {
        rollBack(db);
        throw error;
      } finally {
        this.#handle = undefined;
      }
    });
  }

  /**
   * Runs `step` and words for the person, from the noun of the place, what it got no answer for: a lock it was refused
   * is `Busy`, a file that is gone `NoAnswer`. Any other error stays what it is.
   */
  said<T>(step: () => T): T {
    const { noun, busy } = this.#place;
    try {
      return step();
    } catch (error) {
      if (error instanceof LockBusy) {
        const advice = busy === "try again" ? ", try again in a moment" : "";
        throw new Busy(`${noun} is busy${advice}`, { cause: error });
      }
      if (error instanceof FileGone) throw new NoAnswer(`${noun} was deleted`, { cause: error });
      throw error;
    }
  }

  /** Lets the file go, for good. Closing twice is closing once. */
  close(): void {
    this.#release();
    this.#closed = true;
  }

  /**
   * What the connection met, said as `failureOf` says it. A file that is gone, or that cannot be used, is let go first:
   * SQLite opens read only what it cannot write, and such a connection would stay so after the file became writable.
   */
  #told<T>(step: () => T): T {
    try {
      return step();
    } catch (error) {
      const told = failureOf(error, "other", this.#place.noun);
      if (told instanceof FileGone || told instanceof Unsupported) this.#release();
      throw told;
    }
  }

  /**
   * The open database, connected if it is not: a file replaced since is what a reader reads now, and a writer is told
   * that its own is gone (its work was lost with it).
   */
  #ready(): OpenDatabase {
    if (this.#closed) throw new Closed("the connection was closed");
    if (this.#db !== undefined && this.#lookFor(this.#path) !== this.#file) {
      const lost = this.#place.mode === "write" && this.#file !== undefined;
      this.#release();
      if (lost) throw new FileGone("the file was replaced");
    }
    this.#db ??= this.#connect();
    return this.#db;
  }

  /** Makes the folder (when it is to make the queue), finds the file by the one rule of an open, and tells an empty one. */
  #connect(): OpenDatabase {
    const { create, noun } = this.#place;
    if (this.#path === MEMORY) return this.#empty();
    if (create) makeFolder(this.#path, noun);
    const found = create
      ? this.#open(undefined)
      : opening(this.#path, this.#lookFor, (seen) => this.#open(seen), noun);
    return found ?? this.#empty();
  }

  /**
   * One open of the file. Its id is read after the open and is the key of the connection: a file that is not the one
   * `opening` saw was replaced under the open, and `opening` opens again. A file with nothing in it yet reads as the
   * empty queue.
   */
  #open(seen: string | undefined): OpenDatabase | undefined {
    const { mode, create, noun } = this.#place;
    if (mode === "read" && isEmptyFile(this.#path)) return undefined;
    const db = new OpenDatabase(this.#path, { create });
    try {
      const file = this.#lookFor(this.#path);
      if (file === undefined || (seen !== undefined && file !== seen))
        throw new NoAnswer(`${noun} moved while it was opened`);
      this.#claims.claim(file);
      this.#file = file;
    } catch (error) {
      db.close();
      throw error;
    }
    this.#made = false;
    return db;
  }

  #empty(): OpenDatabase {
    this.#file = undefined;
    this.#made = true;
    return emptyDatabase(this.#place.schema);
  }

  /** The timed acquisition, the one place a busy is a wait: what it meets is told as `failureOf` tells it in that phase. */
  #acquire(db: OpenDatabase, lock: Mode, wait: number): void {
    try {
      this.#begin(db, lock, wait);
    } catch (error) {
      throw failureOf(error, "acquire", this.#place.noun);
    }
  }

  /** The wait is set for this attempt, and what is begun is ended if its first lock fails. */
  #begin(db: OpenDatabase, lock: Mode, wait: number): void {
    db.waitUpTo(wait);
    if (lock === "write") {
      db.run("begin exclusive");
      return;
    }
    db.run("begin");
    try {
      db.query("select count(*) from sqlite_master").get();
    } catch (error) {
      rollBack(db);
      throw error;
    }
  }

  #release(): void {
    const db = this.#db;
    if (this.#file !== undefined) this.#claims.free(this.#file);
    this.#db = undefined;
    this.#file = undefined;
    this.#made = false;
    db?.close();
  }
}

/** The work of an act that asked to read: SQLite refuses its writes (`allowWrites`), and here that is a fault of the code. */
function onlyReading<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (codeOf(error) !== "SQLITE_READONLY") throw error;
    throw new NotWriting("a write is made outside a write act", { cause: error });
  }
}

/** Ends the transaction that failed, when SQLite has not: what is thrown is the failure, not this. */
function rollBack(db: OpenDatabase): void {
  try {
    if (db.inTransaction) db.run("rollback");
  } catch {
    // The failure that is thrown is the cause: a database that cannot roll back is lost with it.
  }
}

/**
 * The connections of one process, and the one place that opens a file: a file has one connection here, because a
 * second one that meets a busy lock breaks the first for good on the system SQLite of macOS (SQLITE_IOERR_LOCK at its
 * close). Registry: it owns the claims, and every `Connection` is made by it.
 */
export class Connections {
  readonly #claims = new Claims();
  readonly #lookFor: typeof fileIdOf;

  /** `lookFor` is how a file is told from another: the real one in the program, a test's own to move a file at a chosen moment. */
  constructor({ lookFor = fileIdOf }: { lookFor?: typeof fileIdOf } = {}) {
    this.#lookFor = lookFor;
  }

  open(path: string, place: Place): Connection {
    return new Connection(path, place, this.#claims, this.#lookFor);
  }
}
