import type { Database } from "bun:sqlite";
import { lasted, type Reading, type Span } from "../domain/awake.ts";
import type { Container } from "../domain/container.ts";
import { type Past, REMEMBERED_RUNS, type Run } from "../domain/estimate.ts";
import { type Finished, HISTORY_LIFE, type Outcome, USUAL_RUNS, usual } from "../domain/history.ts";
import type { Strain } from "../domain/memory-watch.ts";
import { PASS_LIFE } from "../domain/pass.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import type { Lane, Pressure } from "../domain/queue.ts";
import { type ShownLine, shapeOf, type Task } from "../domain/task.ts";
import {
  asMessage,
  emptyDatabase,
  fileIdOf,
  isBusy,
  isDeleted,
  lostQueue,
  openDatabase,
  readDatabase,
  readRepairing,
  type Schema,
} from "./database.ts";
import { Busy } from "./no-answer.ts";

/**
 * What a run is the kind of (`shapeOf`), null for a run an older menisk wrote, which does not know the column: they
 * age out with the last 10 runs of their command. Its one home is this step of `QUEUE_SCHEMA`, which every queue store's writer
 * open and the empty queue that stands in for none run (a reader's repair opens with nothing and runs no step): `create table if not exists` cannot add a column, and a reader
 * that meets a queue without it reads no kind.
 */
function addShape(db: Database): void {
  if (!hasShape(db)) db.run("alter table run add column shape text");
  db.run("create index if not exists run_shape on run (shape)");
}

/**
 * The awake stamps, added after the first schema, nullable: a row that an older menisk wrote has none, and so has a
 * row written where the awake clock cannot be read. A null is an unknown, never the wall clock under another name,
 * and the rules read it as such (`lasted`, `duration`). An older menisk names its columns, so it never sees these.
 * The upgrade step of `QUEUE_SCHEMA` adds them; the history table is made later, by the first write of a history,
 * which may be an older menisk's after the step ran, so every write of a history adds its columns too (`addAwake`).
 * Their one home is these lists.
 */
interface AwakeColumns {
  table: string;
  columns: readonly string[];
}
const JOB_AWAKE: AwakeColumns = { table: "job", columns: ["queued_awake", "started_awake"] };
const STOP_AWAKE: AwakeColumns = { table: "job_stop", columns: ["term_awake"] };
const HISTORY_AWAKE: AwakeColumns = { table: "history", columns: ["waited_awake", "ran_awake"] };
/** What an awake column is read as where a queue has not been upgraded: a missing column reads as null, everywhere. */
const UNREAD = "null";

/** The columns of a table that exist, none for a table that does not (history is made by its first write). */
function columnsOf(db: Database, table: string): Set<string> {
  return new Set(
    db
      .query<{ name: string }, [string]>("select name from pragma_table_info(?)")
      .all(table)
      .map(({ name }) => name),
  );
}

/** Adds the awake columns that a table lacks, if the table exists. Idempotent. */
function addAwake(db: Database, { table, columns }: AwakeColumns) {
  const present = columnsOf(db, table);
  if (present.size === 0) return;
  for (const column of columns) {
    if (!present.has(column)) db.run(`alter table ${table} add column ${column} integer`);
  }
}

function addAwakeColumns(db: Database): void {
  for (const added of [JOB_AWAKE, STOP_AWAKE, HISTORY_AWAKE]) addAwake(db, added);
}

const CREATE = `
  create table if not exists job (
    id integer primary key autoincrement, pid integer not null, born text not null,
    session integer not null, class text not null, task text not null, line text not null,
    folder text not null, content text, priority integer not null, default_cost real not null,
    given_cost real, timeout real not null, queued_at integer not null, started_at integer, cost real,
    command_pid integer, command_born text
  ) strict;
  -- An id names one job for ever, also when the file is deleted while jobs wait and run: those of
  -- the next database start above, at the time of its creation.
  insert into sqlite_sequence (name, seq)
    select 'job', cast(unixepoch('subsec') * 1000 as integer)
    where not exists (select 1 from sqlite_sequence where name = 'job');
  create table if not exists served (
    lane text not null, session integer not null, at integer not null, primary key (lane, session)
  ) strict;
  create table if not exists run (
    id integer primary key autoincrement, task text not null, peak real not null,
    passed integer not null
  ) strict;
  create index if not exists run_task on run (task);
  create table if not exists pass (content text primary key, at integer not null) strict;
  -- What keeps the processes of a job together, beside the job: an older menisk does not know it and
  -- never reads or deletes it. No foreign key, so a job that it deletes does not delete this row.
  create table if not exists job_container (
    job_id integer primary key, kind text not null, value text not null,
    wrapper_pid integer not null, wrapper_born text not null,
    command_pid integer not null, command_born text not null, started_at integer not null
  ) strict;
  -- The stop of a job that nobody watches goes in two steps, TERM then KILL, by different sweeps: this says
  -- which was sent and when, so that one sweeper acts on each step.
  create table if not exists job_stop (
    job_id integer primary key, term_at integer not null, kill_at integer
  ) strict;
`;

/**
 * The queue: the one pair that every queue store's writer open and the empty queue that stands in for none are made
 * from. A reader's repair opens with nothing instead and runs no step.
 */
export const QUEUE_SCHEMA: Schema = { create: CREATE, steps: [addShape, addAwakeColumns] };

/**
 * What a job lived, for the days. Created by the first write of a history, in a transaction of its own:
 * what decides or ends a job never depends on it. Apart from run, which an older menisk still writes and
 * prunes to 10 per command: history is pruned by age, and nothing of it changes how a job is estimated.
 * The session of a row is in a table of its own (see `ANNEX_TABLES`): the processes that wrote `history` before it do not
 * know it, and a column added to their table would be a change of what they run on. The awake columns of a row are
 * not here: history gains them lazily, by each write (`addAwake`), because an older menisk can create the table
 * after the upgrade step ran, with no awake column.
 */
const HISTORY_ROW = `
  create table if not exists history (
    id integer primary key autoincrement, at integer not null, task text not null,
    class text not null, lane text not null, outcome text not null,
    waited integer not null, ran integer, peak real, estimate real not null
  ) strict;
  create index if not exists history_at on history (at);
  create index if not exists history_task on history (task);
`;

/** What a column of a table beside `history` holds. */
type ColumnValue = string | number | null;

/** What the creation of the history and its prune need of a table beside it. */
interface Annexed {
  table: string;
  create: string;
  /** The statement that forgets the rows whose history row is gone. */
  prune: string;
}

/** A table beside `history`, with the one way to write a row of it. */
interface Annex<Row extends Record<string, ColumnValue>> extends Annexed {
  write(db: Database, id: number | bigint, row: Row): void;
}

/**
 * A table that belongs to one row of `history` and has its id. Its creation, its one insert and its prune are all
 * built here from its name and its columns, which are the keys of a row: nothing of a table is written twice. The
 * rows to forget are the ones older than the oldest row of `history`. `indexed` is a column to look the rows up by.
 */
function annex<Row extends Record<string, ColumnValue>>(
  table: string,
  columns: Record<keyof Row & string, string>,
  indexed?: keyof Row & string,
): Annex<Row> {
  const names = Object.keys(columns);
  const definitions = Object.entries(columns).map(([name, type]) => `${name} ${type}`);
  const lookup = indexed
    ? `create index if not exists ${table}_${indexed} on ${table} (${indexed}, id);`
    : "";
  const insert = `insert into ${table} (id, ${names.join(", ")}) values ($id, ${names.map((name) => `$${name}`).join(", ")})`;
  return {
    table,
    create: `create table if not exists ${table} (id integer primary key, ${definitions.join(", ")}) strict; ${lookup}`,
    prune: `delete from ${table} where id < (select min(id) from history)`,
    write: (db, id, row) => void db.query(insert).run({ id, ...row }),
  };
}

/** The session of a row, which an older menisk does not know. */
const SESSION = annex<{ session: number }>(
  "history_session",
  { session: "integer not null" },
  "session",
);

/** What the memory of a run did, for the decision on where the line of a runaway is. */
const STRAIN = annex<{ above: number; pressure: Pressure | null }>("history_strain", {
  above: "integer not null",
  pressure: "text",
});

/** Every table beside `history`: the one list that creates them, and that `remember` prunes. */
export const ANNEX_TABLES: readonly Annexed[] = [SESSION, STRAIN];

const HISTORY = HISTORY_ROW + ANNEX_TABLES.map(({ create }) => create).join("\n");

/**
 * When the latest version was last asked for, and what was answered: one row, in a table of its own that
 * an older menisk does not know. Created by the first write, in the same transaction.
 */
const UPDATE_CHECK = `
  create table if not exists update_check (
    id integer primary key check (id = 1), asked_at integer not null, latest text
  ) strict;
`;

/** The last time the latest version was asked for; `latest` is the last answer, null when there was none. */
export interface UpdateCheck {
  askedAt: number;
  latest: string | null;
}

/** Its own identity is the one of the `menisk run` that waits for it. */
export interface NewJob extends ProcessIdentity {
  session: number;
  class: string;
  /** Jobs of one task share their memory history. */
  task: Task;
  line: ShownLine;
  folder: string;
  /** What a pass of this job would prove, null when a pass is not kept. */
  content: string | null;
  priority: boolean;
  defaultCost: number;
  givenCost: number | null;
  /** Minutes of run time. */
  timeout: number;
  /** Epoch milliseconds of its arrival, and the awake reading of it. */
  queuedAt: number;
  /** Null where the awake clock could not be read. */
  queuedAwake: number | null;
}

/** What a finished job leaves. */
export interface Remembered extends Finished {
  task: Task;
  /** The coding agent process the job came from. */
  session: number;
  /** What its memory did; null for a command that did not run (`kept`). */
  strain: Strain | null;
}

export interface StoredJob extends Omit<NewJob, "task" | "line"> {
  /** What was kept: its text, as read back. */
  task: string;
  line: string;
  id: number;
  /** Epoch milliseconds, null while it waits. */
  startedAt: number | null;
  /** Null while it waits, and where no awake clock was read (an older menisk, or a machine that cannot). */
  startedAwake: number | null;
  /** The command itself (behind its guard, in a container), null until it is started. */
  command: ProcessIdentity | null;
  /** What keeps its processes together, null for a job that has none: a terminal, or an older menisk. */
  container: Container | null;
}

/** What `job_container` keeps of one job. */
export interface HeldContainer {
  container: Container;
  /** The `menisk run` that watches it, whose death tells nothing of its command. */
  wrapper: ProcessIdentity;
  command: ProcessIdentity;
  startedAt: number;
}

export interface StoredRunningJob extends StoredJob {
  startedAt: number;
  cost: number;
}

type Row<J extends StoredJob> = Omit<J, "priority" | "command" | "container"> & {
  priority: number;
  commandPid: number | null;
  commandBorn: string | null;
};

function jobOf<J extends StoredJob>({ priority, commandPid, commandBorn, ...row }: Row<J>) {
  const command =
    commandPid === null || commandBorn === null ? null : { pid: commandPid, born: commandBorn };
  return { ...row, priority: priority === 1, command, container: null };
}

interface ContainerRow {
  jobId: number;
  kind: string;
  value: string;
  wrapperPid: number;
  wrapperBorn: string;
  commandPid: number;
  commandBorn: string;
  startedAt: number;
}

/** A kind that this menisk does not know (written by another system's) is no container here. */
function containerOf({ kind, value }: ContainerRow): Container | null {
  const at = value.indexOf(":");
  if (kind !== "session" || at < 1) return null;
  return { kind, id: Number(value.slice(0, at)), born: value.slice(at + 1) };
}

/** A job of a session that ended and was run (not one a pass answered), for a person who looks. */
export interface FinishedStep {
  class: string;
  outcome: Outcome;
  /** Run time, null when not known; `duration` tells the milliseconds. */
  ran: Span | null;
  /** Epoch milliseconds when it ended. */
  at: number;
}

/** A row of history as the table gives it: both clocks of each time, to be read through `duration`. */
interface TimedRow extends Omit<Finished, "waited" | "ran"> {
  waited: number;
  waitedAwake: number | null;
  ran: number | null;
  ranAwake: number | null;
}

type StepRow = Omit<FinishedStep, "ran"> & { ran: number | null; ranAwake: number | null };

/** The state of the queue: the jobs that live now, and what past ones taught. */
export class QueueStore {
  readonly #path: string;
  readonly #readOnly: boolean;
  readonly #wait: number;
  readonly #create: boolean;
  #opened: Database | undefined;
  #file: string | undefined;

  /**
   * `create` is for the life of the store: a store that writes makes the queue only when it is `menisk run`'s.
   * Any other command opens the queue that is there, and where there is none it works on an empty one that is
   * never written to disk (see `#db`), so that what it writes (the memory of the update check, a sweep that has
   * nothing to sweep) is lost with the process, and the queue is still made by the first `menisk run` only.
   */
  constructor(path: string, { readOnly = false, wait = 0, create = true } = {}) {
    this.#path = path;
    this.#readOnly = readOnly;
    this.#wait = wait;
    this.#create = create;
  }

  /**
   * A store that only reads, for a screen that looks every second: it creates nothing, a missing queue is an empty
   * one (see `openedOf`), and its transactions are deferred. The queue keeps its journal in a file (not WAL), so a reading holds a shared lock for the
   * milliseconds it lasts, which a writer waits for, and it waits at most `wait` milliseconds for a writer.
   * Only the methods that read may be called on it.
   */
  static reading(path: string, wait: number): QueueStore {
    return new QueueStore(path, { readOnly: true, wait });
  }

  /** Opened by the first transaction, which says when the database is busy. */
  get #db(): Database {
    this.#opened ??= this.#open();
    return this.#opened;
  }

  #open(): Database {
    const { db, file } = openedOf(this.#path, () =>
      this.#readOnly
        ? readDatabase(this.#path, this.#wait)
        : openDatabase(this.#path, QUEUE_SCHEMA, { create: this.#create }),
    );
    this.#file = file;
    return db;
  }

  /**
   * Whether a queue lies where the store looked: the store is opened to say so (no transaction, so no lock beyond
   * the open), and none is made.
   */
  hasQueue(): boolean {
    this.#said(() => this.#db);
    return this.#file !== undefined;
  }

  /** Opens the queue now: one that is there is brought to the current schema, none is made. */
  upgrade(): void {
    this.transaction(() => undefined);
  }

  /**
   * One process at a time: what is read inside stays true until the end. When the file was deleted,
   * the next transaction opens a new one.
   */
  transaction<T>(work: () => T): T {
    // Only a writer that opened a file can lose it. A reader, and a store that stood in for no queue, read what lies
    // there now.
    if (this.#opened && fileIdOf(this.#path) !== this.#file) {
      if (!this.#readOnly && this.#file !== undefined) this.#lost();
      this.close();
    }
    const run = (): T => {
      const transaction = this.#db.transaction(work);
      return this.#readOnly ? transaction.deferred() : transaction.exclusive();
    };
    // A reader meets a half-written queue at any of its readings, the first or not: it repairs it and reads again.
    return this.#said(() => (this.#readOnly ? readRepairing(this.#path, this.#wait, run) : run()));
  }

  /** What this store does is said as `toldOf` says it; a file it lost is closed first. */
  #said<T>(act: () => T): T {
    return toldOf(act, BUSY_NOW, (cause) => this.#lost(cause));
  }

  /**
   * The file this store opened is gone: said, and the next transaction opens what lies there. A writer's work is
   * lost with it; a reader asks again at its next reading (the screen keeps its last picture until then), so no
   * reading ever retries itself.
   */
  #lost(cause?: unknown): never {
    this.close();
    throw lostQueue(cause);
  }

  add({ task, line, priority, ...job }: NewJob): number {
    const { lastInsertRowid } = this.#db
      .query(
        `insert into job (pid, born, session, class, task, line, folder, content, priority,
           default_cost, given_cost, timeout, queued_at, queued_awake)
         values ($pid, $born, $session, $class, $task, $line, $folder, $content, $priority,
           $defaultCost, $givenCost, $timeout, $queuedAt, $queuedAwake)`,
      )
      .run({ ...job, task: task.text, line: line.text, priority: priority ? 1 : 0 });
    return Number(lastInsertRowid);
  }

  jobs(): StoredJob[] {
    return this.#withContainers(
      this.#db.query<Row<StoredJob>, []>(`select ${this.#jobColumns()} from job`).all().map(jobOf),
    );
  }

  waiting(): StoredJob[] {
    return this.#withContainers(
      this.#db
        .query<Row<StoredJob>, []>(
          `select ${this.#jobColumns()} from job where started_at is null order by id`,
        )
        .all()
        .map(jobOf),
    );
  }

  running(): StoredRunningJob[] {
    return this.#withContainers(
      this.#db
        .query<Row<StoredRunningJob>, []>(
          `select ${this.#jobColumns()}, cost from job where started_at is not null order by id`,
        )
        .all()
        .map(jobOf),
    );
  }

  /** The columns of a job; the awake ones read as null on a queue that no writer of this version has upgraded. */
  #jobColumns(): string {
    const [queued = UNREAD, started = UNREAD] = this.#awakeColumns(JOB_AWAKE);
    return `id, pid, born, session, class, task, line, folder, content, priority,
      default_cost as defaultCost, given_cost as givenCost, timeout, queued_at as queuedAt,
      ${queued} as queuedAwake, started_at as startedAt, ${started} as startedAwake,
      command_pid as commandPid, command_born as commandBorn`;
  }

  /**
   * What reads the awake columns of a table: each column, or null for each that the table lacks. The one rule for a
   * missing column, for every reader: a reader cannot add it.
   */
  #awakeColumns({ table, columns }: AwakeColumns): string[] {
    const present = columnsOf(this.#db, table);
    return columns.map((column) => (present.has(column) ? column : UNREAD));
  }

  #withContainers<J extends StoredJob>(jobs: J[]): J[] {
    const held = new Map(this.containers().map((one) => [one.jobId, one]));
    return jobs.map((job) => {
      const row = held.get(job.id);
      return { ...job, container: row ? containerOf(row) : null };
    });
  }

  /** Every row of `job_container`, a job that an older menisk deleted included. */
  containers(): ContainerRow[] {
    return this.#db
      .query<ContainerRow, []>(
        `select job_id as jobId, kind, value, wrapper_pid as wrapperPid, wrapper_born as wrapperBorn,
           command_pid as commandPid, command_born as commandBorn, started_at as startedAt
         from job_container`,
      )
      .all();
  }

  /** Where the processes of a job are kept together, for as long as the job is. */
  holdContainer(id: number, held: HeldContainer): void {
    const { container, wrapper, command, startedAt } = held;
    this.#db
      .query(
        `insert or replace into job_container
           (job_id, kind, value, wrapper_pid, wrapper_born, command_pid, command_born, started_at)
         values (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        container.kind,
        `${container.id}:${container.born}`,
        wrapper.pid,
        wrapper.born,
        command.pid,
        command.born,
        startedAt,
      );
  }

  /** The rows of jobs that an older menisk freed: nothing holds them. */
  forgetOrphanContainers(): void {
    this.#db.query("delete from job_container where job_id not in (select id from job)").run();
    this.#db.query("delete from job_stop where job_id not in (select id from job)").run();
  }

  isWaiting(id: number): boolean {
    return this.#db.query("select 1 from job where id = ? and started_at is null").get(id) !== null;
  }

  start(id: number, cost: number, at: Reading): void {
    this.#db
      .query("update job set started_at = ?, started_awake = ?, cost = ? where id = ?")
      .run(at.wall, at.awake, cost, id);
  }

  serve(lane: Lane, session: number, at: number): void {
    this.#db
      .query("insert or replace into served (lane, session, at) values (?, ?, ?)")
      .run(lane, session, at);
  }

  /** The place of a job is also the one of its command, which may outlive its `menisk run`. */
  holdFor(id: number, command: ProcessIdentity): void {
    this.#db
      .query("update job set command_pid = ?, command_born = ? where id = ?")
      .run(command.pid, command.born, id);
  }

  /** When this lane last served this session, null if it never did. */
  servedAt(lane: Lane, session: number): number | null {
    const row = this.#db
      .query<{ at: number }, [string, number]>(
        "select at from served where lane = ? and session = ?",
      )
      .get(lane, session);
    return row?.at ?? null;
  }

  remove(id: number): void {
    this.#db.query("delete from job where id = ?").run(id);
    this.#db.query("delete from job_container where job_id = ?").run(id);
    this.#db.query("delete from job_stop where job_id = ?").run(id);
  }

  /**
   * Claims the next step of the stop of an abandoned job, for the one sweeper that asks first: TERM, then KILL once
   * `grace` ms have passed since the TERM (`lasted`: awake time when the TERM has an awake stamp and this sweeper
   * reads one, the calendar otherwise, so a TERM of an older menisk keeps its grace). Undefined when the other step
   * is done or not yet due. Call it inside a transaction.
   */
  claimStop(id: number, now: Reading, grace: number): "term" | "kill" | undefined {
    const row = this.#db
      .query<{ termAt: number; termAwake: number | null; killAt: number | null }, [number]>(
        "select term_at as termAt, term_awake as termAwake, kill_at as killAt from job_stop where job_id = ?",
      )
      .get(id);
    if (!row) {
      this.#db
        .query("insert into job_stop (job_id, term_at, term_awake) values (?, ?, ?)")
        .run(id, now.wall, now.awake);
      return "term";
    }
    const termed = { wall: row.termAt, awake: row.termAwake };
    if (row.killAt !== null || lasted(termed, now) < grace) return undefined;
    this.#db.query("update job_stop set kill_at = ? where job_id = ?").run(now.wall, id);
    return "kill";
  }

  /** The jobs that were asked to end and not yet forced: their place is held until the force. */
  stopping(): Set<number> {
    return new Set(
      this.#db
        .query<{ id: number }, []>("select job_id as id from job_stop where kill_at is null")
        .all()
        .map(({ id }) => id),
    );
  }

  /** What the last runs of a task, and of commands of its kind, taught. */
  past(task: string): Past {
    return pastIn(this.#db, task);
  }

  saveRun({ text: task }: Task, { peak, passed }: Run): void {
    this.#db
      .query("insert into run (task, shape, peak, passed) values (?, ?, ?, ?)")
      .run(task, shapeOf(task), peak, passed ? 1 : 0);
    this.#db
      .query(
        `delete from run where task = $task and id not in
           (select id from run where task = $task order by id desc limit $kept)`,
      )
      .run({ task, kept: REMEMBERED_RUNS });
  }

  /**
   * In a transaction of its own, one insert and the forgetting of what is older than the memory of the
   * days. A `kept` job gets the time its command usually takes, on each clock.
   */
  remember(job: Remembered, now: number): void {
    this.transaction(() => {
      this.#db.run(HISTORY);
      addAwake(this.#db, HISTORY_AWAKE);
      const { session, strain, waited, ran: lived, task, ...finished } = job;
      const ran = job.outcome === "kept" ? this.#usualRun(task.text) : lived;
      const { lastInsertRowid } = this.#db
        .query(
          `insert into history (at, task, class, lane, outcome, waited, waited_awake, ran, ran_awake, peak, estimate)
           values ($now, $task, $class, $lane, $outcome, $waited, $waitedAwake, $ran, $ranAwake, $peak, $estimate)`,
        )
        .run({
          ...finished,
          task: task.text,
          now,
          waited: waited.wall,
          waitedAwake: waited.awake,
          ran: ran?.wall ?? null,
          ranAwake: ran?.awake ?? null,
        });
      SESSION.write(this.#db, lastInsertRowid, { session });
      if (strain) this.#rememberStrain(lastInsertRowid, strain);
      this.#db.query("delete from history where at < ?").run(now - HISTORY_LIFE);
      for (const { prune } of ANNEX_TABLES) this.#db.run(prune);
    });
  }

  #rememberStrain(id: number | bigint, { above, pressureAtPeak }: Strain): void {
    STRAIN.write(this.#db, id, { above, pressure: pressureAtPeak ?? null });
  }

  /**
   * What jobs finished since `since` (epoch milliseconds), inside a transaction. Reads only: no history is none. Each
   * time comes with both clocks, the awake one null for a row that has none: the choice is `duration`'s.
   */
  finishedSince(since: number): Finished[] {
    if (!this.#made("history")) return [];
    const [waitedAwake = UNREAD, ranAwake = UNREAD] = this.#awakeColumns(HISTORY_AWAKE);
    return this.#db
      .query<TimedRow, [number]>(
        `select class, lane, outcome, waited, ${waitedAwake} as waitedAwake, ran, ${ranAwake} as ranAwake,
           peak, estimate from history where at >= ?`,
      )
      .all(since)
      .map(({ waited, waitedAwake: awake, ran, ranAwake: ranned, ...row }) => ({
        ...row,
        waited: { wall: waited, awake },
        ran: ran === null ? null : { wall: ran, awake: ranned },
      }));
  }

  /**
   * Inside a transaction, reads only (history is made by the first job that ends, and this makes no table): for
   * each session, the jobs it ran that ended since `since`, newest first, at most `most` of them.
   */
  finishedSteps(since: number, most: number): Map<number, FinishedStep[]> {
    const steps = new Map<number, FinishedStep[]>();
    if (!this.#made(SESSION.table)) return steps;
    const [, ranAwake = UNREAD] = this.#awakeColumns(HISTORY_AWAKE);
    // The sessions of the rows from the first one of the window on, then for each the newest `most` of its own,
    // newest first: the index of `history_session` ends each walk after `most` rows, so no step is numbered to
    // be left out, and none is joined to find who it belongs to.
    const sessions = this.#db
      .query<{ session: number }, [number]>(
        `select distinct session from ${SESSION.table}
         where id >= (select min(id) from history where at >= ?1)`,
      )
      .all(since);
    const newest = this.#db.query<StepRow, [number, number, number]>(
      `select h.class, h.outcome, h.ran, ${ranAwake} as ranAwake, h.at
       from ${SESSION.table} s join history h on h.id = s.id
       where s.session = ?1 and h.outcome != 'kept' and h.at >= ?2 order by s.id desc limit ?3`,
    );
    for (const { session } of sessions) {
      const own = newest.all(session, since, most).map(({ ran, ranAwake: awake, ...step }) => ({
        ...step,
        ran: ran === null ? null : { wall: ran, awake },
      }));
      if (own.length > 0) steps.set(session, own);
    }
    return steps;
  }

  /** Inside a transaction. Reads only: a store that never asked has no table, and this does not make one. */
  updateCheck(): UpdateCheck | undefined {
    if (!this.#made("update_check")) return undefined;
    return (
      this.#db
        .query<UpdateCheck, []>("select asked_at as askedAt, latest from update_check")
        .get() ?? undefined
    );
  }

  /** Inside a transaction. A question without an answer keeps the last answer. */
  saveUpdateCheck(askedAt: number, latest: string | null): void {
    this.#db.run(UPDATE_CHECK);
    this.#db
      .query(
        `insert into update_check (id, asked_at, latest) values (1, $askedAt, $latest)
         on conflict (id) do update set asked_at = excluded.asked_at,
           latest = coalesce(excluded.latest, latest)`,
      )
      .run({ askedAt, latest });
  }

  /** Whether a table exists: a table made by the first write that needs it is no error for who only reads. */
  #made(table: string): boolean {
    return (
      this.#db.query("select 1 from sqlite_master where type = 'table' and name = ?").get(table) !==
      null
    );
  }

  /**
   * The median of the last passes of a task, on each clock on its own: the calendar one is known whenever a pass ran,
   * the awake one only from the passes that read it. Null when no pass ran.
   */
  #usualRun(task: string): Span | null {
    const times = this.#db
      .query<{ ran: number; ranAwake: number | null }, [string, number]>(
        `select ran, ran_awake as ranAwake from history where task = ? and outcome = 'passed' and ran is not null
         order by id desc limit ?`,
      )
      .all(task, USUAL_RUNS);
    const wall = usual(times.map(({ ran }) => ran));
    const awake = usual(times.flatMap(({ ranAwake }) => (ranAwake === null ? [] : [ranAwake])));
    return wall === null ? null : { wall, awake };
  }

  hasPassed(content: string, now: number): boolean {
    const pass = this.#db
      .query("select 1 from pass where content = ? and at > ?")
      .get(content, now - PASS_LIFE);
    return pass !== null;
  }

  savePass(content: string, now: number): void {
    this.#db.query("insert or replace into pass (content, at) values (?, ?)").run(content, now);
    this.#db.query("delete from pass where at <= ?").run(now - PASS_LIFE);
  }

  forgetPass(content: string): void {
    this.#db.query("delete from pass where content = ?").run(content);
  }

  close(): void {
    this.#opened?.close();
    this.#opened = undefined;
  }
}

/**
 * The last runs of a task, for who only looks: it waits `wait` milliseconds for a writer at most, then
 * says the queue is busy. No file is no history, as on a new machine where nothing has run yet, and so
 * is a file with no `run` table (empty, or made by something else): the first `menisk run` makes it.
 */
export function readRuns(
  path: string,
  task: string,
  wait: number,
  /** How the runs are read, so that what a system says of a deleted file can be said to it on any system. */
  readFrom: typeof storedPastOf = storedPastOf,
): Past {
  return toldOf(
    () =>
      readRepairing(path, wait, () =>
        pastRunsOf(openedOf(path, () => readDatabase(path, wait)).db, task, readFrom),
      ),
    BUSY_LATER,
  );
}

/** What `readRuns` reads, in a database opened for it and closed after: the file may be deleted while it is read. */
function pastRunsOf(db: Database, task: string, readFrom: typeof storedPastOf): Past {
  try {
    return readFrom(db, task);
  } finally {
    db.close();
  }
}

/** What is said when a writer holds the queue for longer than a store waits for it, by a store and by a reading of the runs. */
const BUSY_NOW = "the queue is busy";
const BUSY_LATER = "the queue is busy, try again in a moment";

/**
 * Says what an act on the queue met, once and in one place: a writer that held it for too long is `Busy`, a file that
 * is gone is `lostQueue` (or what `lost` makes of it), what cannot be used is `Unsupported`. A half-written queue is
 * left as it is, for `readRepairing` to repair.
 */
function toldOf<T>(
  act: () => T,
  busy: string,
  lost: (cause: unknown) => never = (cause) => {
    throw lostQueue(cause);
  },
): T {
  try {
    return act();
  } catch (error) {
    if (isBusy(error)) throw new Busy(busy, { cause: error });
    if (isDeleted(error)) lost(error);
    throw asMessage(error);
  }
}

/**
 * The one way every store opens the queue, whatever it does with it: no queue is an empty queue (a new machine,
 * where nothing has run yet, a queue deleted since, or one whose schema is not made yet), held in memory. A store
 * that does not create never makes the file: the first `menisk run` does, and the next transaction finds it.
 * `file` is the one that was opened, none for the empty queue: a store with none opens what lies there now.
 */
function openedOf(
  path: string,
  open: () => Database | undefined,
): { db: Database; file: string | undefined } {
  const db = open();
  return db ? { db, file: fileIdOf(path) } : { db: emptyDatabase(QUEUE_SCHEMA), file: undefined };
}

/** The table is the fact asked for, not an error read for what it says. */
function hasRuns(db: Database): boolean {
  return (
    db.query("select 1 from sqlite_master where type = 'table' and name = 'run'").get() !== null
  );
}

function storedPastOf(db: Database, task: string): Past {
  return hasRuns(db) ? pastIn(db, task) : { own: [], alike: [] };
}

function pastIn(db: Database, task: string): Past {
  return { own: runsIn(db, task), alike: hasShape(db) ? alikeIn(db, task) : [] };
}

/** Whether the queue knows the kind of a run: one made by an older menisk, read before any writer upgraded it, does not. */
function hasShape(db: Database): boolean {
  return db.query("select 1 from pragma_table_info('run') where name = 'shape'").get() !== null;
}

function toRuns(rows: { peak: number; passed: number }[]): Run[] {
  return rows.map(({ peak, passed }) => ({ peak, passed: passed === 1 }));
}

function runsIn(db: Database, task: string): Run[] {
  return toRuns(
    db
      .query<{ peak: number; passed: number }, [string]>(
        "select peak, passed from run where task = ? order by id",
      )
      .all(task),
  );
}

/** Read with a limit, never pruned: the pruning of each task already keeps the last runs of every kind. */
export const ALIKE_RUNS = "select peak, passed from run where shape = ? order by id desc limit ?";

function alikeIn(db: Database, task: string): Run[] {
  return toRuns(
    db
      .query<{ peak: number; passed: number }, [string, number]>(ALIKE_RUNS)
      .all(shapeOf(task), REMEMBERED_RUNS),
  );
}
