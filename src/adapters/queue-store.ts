import type { Attempt } from "../domain/acts.ts";
import type { Reading, Span } from "../domain/awake.ts";
import type { Container } from "../domain/container.ts";
import { NO_PAST, type Past, REMEMBERED_RUNS, type Run } from "../domain/estimate.ts";
import { type Finished, HISTORY_LIFE, type Outcome, USUAL_RUNS, usual } from "../domain/history.ts";
import type { Strain } from "../domain/memory-watch.ts";
import { PASS_LIFE } from "../domain/pass.ts";
import { identityIn, type ProcessIdentity, rowOf, textOf } from "../domain/processes.ts";
import type { Lane, Pressure } from "../domain/queue.ts";
import type { HeldRefusal, RefusalKey } from "../domain/refusal.ts";
import { merged, type StopState } from "../domain/stop-record.ts";
import { plainOf, type ShownLine, shapeOf, type Task } from "../domain/task.ts";
import {
  type BusyAdvice,
  type Connection,
  type Connections,
  type Handle,
  runEach,
  type Schema,
  type Statements,
} from "./connections.ts";
import { hash } from "./hash.ts";

/**
 * What a run is the kind of (`shapeOf`), null for a run an older menisk wrote, which does not know the column: they
 * age out with the last 10 runs of their command. Its one home is this step of `QUEUE_SCHEMA`, which the first act of every
 * queue store's write connection and the empty queue that stands in for none run (a read connection makes nothing and
 * runs no step): `create table if not exists` cannot add a column, and a reader that meets a queue without it reads no
 * kind.
 */
function addShape(db: Handle): void {
  if (!hasShape(db)) db.run("alter table run add column shape text");
  db.run("create index if not exists run_shape on run (shape)");
}

/**
 * The columns added after the first schema, nullable: a row that an older menisk wrote has none. An older menisk names
 * its columns, so it never sees these. The upgrade step of `QUEUE_SCHEMA` adds them; the history table is made later,
 * by the first write of a history, which may be an older menisk's after the step ran, so every write of a history adds
 * its columns too (`addLate`). Their one home is these lists.
 *
 * Most are awake stamps, null too in a row written where the awake clock cannot be read. A null is an unknown, never
 * the wall clock under another name, and the rules read it as such (`lasted`, `duration`).
 */
interface LateColumns {
  table: string;
  columns: readonly (readonly [name: string, type: "integer" | "text"])[];
}
const JOB_LATE: LateColumns = {
  table: "job",
  columns: [
    ["queued_awake", "integer"],
    ["started_awake", "integer"],
  ],
};
/** `found` is what the looks of a stop found, one process a line (`textOf`): the next step may be another process's. */
const STOP_LATE: LateColumns = {
  table: "job_stop",
  columns: [
    ["term_awake", "integer"],
    ["kill_awake", "integer"],
    ["found", "text"],
  ],
};
const HISTORY_LATE: LateColumns = {
  table: "history",
  columns: [
    ["waited_awake", "integer"],
    ["ran_awake", "integer"],
  ],
};
/** What a late column is read as where a queue has not been upgraded: a missing column reads as null, everywhere. */
const UNREAD = "null";

/** The columns of a table that exist, none for a table that does not (history is made by its first write). */
function columnsOf(db: Handle, table: string): Set<string> {
  return new Set(
    db
      .query<{ name: string }, [string]>("select name from pragma_table_info(?)")
      .all(table)
      .map(({ name }) => name),
  );
}

/** Adds the late columns that a table lacks, if the table exists. Idempotent. */
function addLate(db: Handle, { table, columns }: LateColumns) {
  const present = columnsOf(db, table);
  if (present.size === 0) return;
  for (const [name, type] of columns) {
    if (!present.has(name)) db.run(`alter table ${table} add column ${name} ${type}`);
  }
}

function addLateColumns(db: Handle): void {
  for (const added of [JOB_LATE, STOP_LATE, HISTORY_LATE]) addLate(db, added);
}

const CREATE: Statements = [
  `create table if not exists job (
    id integer primary key autoincrement, pid integer not null, born text not null,
    session integer not null, class text not null, task text not null, line text not null,
    folder text not null, content text, priority integer not null, default_cost real not null,
    given_cost real, timeout real not null, queued_at integer not null, started_at integer, cost real,
    command_pid integer, command_born text
  ) strict`,
  // An id names one job for ever, also when the file is deleted while jobs wait and run: those of
  // the next database start above, at the time of its creation.
  `insert into sqlite_sequence (name, seq)
    select 'job', cast(unixepoch('subsec') * 1000 as integer)
    where not exists (select 1 from sqlite_sequence where name = 'job')`,
  `create table if not exists served (
    lane text not null, session integer not null, at integer not null, primary key (lane, session)
  ) strict`,
  // What is refused and since when (`domain/refusal.ts`): an older menisk does not know the table, so a job it
  // starts leaves its row, which is then forgotten.
  `create table if not exists refusal (
    lane text not null, session integer not null, command_id text not null,
    since_at integer not null, since_awake integer, seen_at integer not null, seen_awake integer,
    weight real not null,
    primary key (lane, session, command_id)
  ) strict`,
  `create table if not exists run (
    id integer primary key autoincrement, task text not null, peak real not null,
    passed integer not null
  ) strict`,
  "create index if not exists run_task on run (task)",
  "create table if not exists pass (content text primary key, at integer not null) strict",
  // What keeps the processes of a job together, beside the job: an older menisk does not know it and
  // never reads or deletes it. No foreign key, so a job that it deletes does not delete this row.
  `create table if not exists job_container (
    job_id integer primary key, kind text not null, value text not null,
    wrapper_pid integer not null, wrapper_born text not null,
    command_pid integer not null, command_born text not null, started_at integer not null
  ) strict`,
  // The stop of a job that nobody watches goes in two steps, TERM then KILL, by different sweeps: this says
  // which was sent and when, for the next one to go on from. What they found is a late column (`STOP_LATE`).
  `create table if not exists job_stop (
    job_id integer primary key, term_at integer not null, kill_at integer
  ) strict`,
];

/**
 * The queue: the one pair that the first act of every queue store's write connection and the empty queue that stands
 * in for none are made from. A read connection makes nothing and runs no step.
 */
export const QUEUE_SCHEMA: Schema = { create: CREATE, steps: [addShape, addLateColumns] };

/**
 * What a job lived, for the days. Created by the first write of a history, in a transaction of its own:
 * what decides or ends a job never depends on it. Apart from run, which an older menisk still writes and
 * prunes to 10 per command: history is pruned by age, and nothing of it changes how a job is estimated.
 * The session of a row is in a table of its own (see `ANNEX_TABLES`): the processes that wrote `history` before it do not
 * know it, and a column added to their table would be a change of what they run on. The awake columns of a row are
 * not here: history gains them lazily, by each write (`addLate`), because an older menisk can create the table
 * after the upgrade step ran, with no awake column.
 */
const HISTORY_ROW: Statements = [
  `create table if not exists history (
    id integer primary key autoincrement, at integer not null, task text not null,
    class text not null, lane text not null, outcome text not null,
    waited integer not null, ran integer, peak real, estimate real not null
  ) strict`,
  "create index if not exists history_at on history (at)",
  "create index if not exists history_task on history (task)",
];

/** What a column of a table beside `history` holds. */
type ColumnValue = string | number | null;

/** What the creation of the history and its prune need of a table beside it. */
interface Annexed {
  table: string;
  create: Statements;
  /** The statement that forgets the rows whose history row is gone. */
  prune: string;
}

/** A table beside `history`, with the one way to write a row of it. */
interface Annex<Row extends Record<string, ColumnValue>> extends Annexed {
  write(db: Handle, id: number | bigint, row: Row): void;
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
    ? [`create index if not exists ${table}_${indexed} on ${table} (${indexed}, id)`]
    : [];
  const insert = `insert into ${table} (id, ${names.join(", ")}) values ($id, ${names.map((name) => `$${name}`).join(", ")})`;
  return {
    table,
    create: [
      `create table if not exists ${table} (id integer primary key, ${definitions.join(", ")}) strict`,
      ...lookup,
    ],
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

/** The pressure of the machine when a run started, to judge what starting past a refused job costs. */
const START = annex<{ pressure: Pressure }>("history_start", { pressure: "text not null" });

/** Every table beside `history`: the one list that creates them, and that `remember` prunes. */
export const ANNEX_TABLES: readonly Annexed[] = [SESSION, STRAIN, START];

const HISTORY: Statements = [...HISTORY_ROW, ...ANNEX_TABLES.flatMap(({ create }) => create)];

/**
 * When the latest version was last asked for, and what was answered: one row, in a table of its own that
 * an older menisk does not know. Created by the first write, in the same transaction.
 */
const UPDATE_CHECK: Statements = [
  `create table if not exists update_check (
    id integer primary key check (id = 1), asked_at integer not null, latest text
  ) strict`,
];

/** The last time the latest version was asked for; `latest` is the last answer, null when there was none. */
export interface UpdateCheck {
  askedAt: number;
  latest: string | null;
}

/** Its own identity is the one of the `menisk run` that waits for it. */
export interface JobFacts extends ProcessIdentity {
  session: number;
  class: string;
  /** Jobs of one task share their memory history. */
  task: Task;
  line: ShownLine;
  folder: string;
  /** What a pass of this job would prove, null when a pass is not kept. */
  content: string | null;
  priority: boolean;
  /** GB its rule says: what a row with no weight is read by. */
  defaultCost: number;
  /** Minutes of run time. */
  timeout: number;
  /** Epoch milliseconds of its arrival, and the awake reading of it. */
  queuedAt: number;
  /** Null where the awake clock could not be read. */
  queuedAwake: number | null;
}

/** A job as it enters the queue. */
export interface NewJob extends JobFacts {
  /**
   * GB, decided once by the process that owns the row, so that every process reads the same weight. Its column is
   * `given_cost`, which an older menisk already takes over its own estimate.
   */
  weight: number;
}

/** What a finished job leaves. */
export interface Remembered extends Finished {
  task: Task;
  /** The coding agent process the job came from. */
  session: number;
  /** What its memory did; null for a command that did not run (`kept`). */
  strain: Strain | null;
  /** The pressure of the machine when it started; null for a command that did not run. */
  pressureAtStart: Pressure | null;
}

export interface StoredJob extends Omit<JobFacts, "task" | "line"> {
  /** What was kept: its text, as read back. */
  task: string;
  line: string;
  /** The hash of its task, for what is kept beyond the job: an older menisk writes its line with the secrets in it. */
  commandId: string;
  id: number;
  /** As `NewJob.weight`; null for a row an older menisk wrote with no `--cost`, which its rule weighs. */
  weight: number | null;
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

type Row<J extends StoredJob> = Omit<J, "priority" | "command" | "commandId" | "container"> & {
  priority: number;
  commandPid: number | null;
  commandBorn: string | null;
};

/** What tells a command line apart where its text must not be kept. */
export const commandIdOf = (task: string): string => hash(task);

function jobOf<J extends StoredJob>({ priority, commandPid, commandBorn, ...row }: Row<J>) {
  const command =
    commandPid === null || commandBorn === null ? null : { pid: commandPid, born: commandBorn };
  return {
    ...row,
    commandId: commandIdOf(row.task),
    priority: priority === 1,
    command,
    container: null,
  };
}

interface StopRow {
  id: number;
  termAt: number;
  termAwake: number | null;
  killAt: number | null;
  killAwake: number | null;
  found: string | null;
}

function stopOf({ termAt, termAwake, killAt, killAwake, found }: StopRow): StopState {
  return {
    asked: { wall: termAt, awake: termAwake },
    killDue: killAt === null ? null : { wall: killAt, awake: killAwake },
    found: (found ?? "").split("\n").flatMap((line) => identityIn(line) ?? []),
  };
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
  const leader = identityIn(value);
  if (kind !== "session" || !leader) return null;
  return { kind, id: leader.pid, born: leader.born };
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

/** A row of `refusal` as the table gives it. */
interface RefusalRow extends RefusalKey {
  sinceAt: number;
  sinceAwake: number | null;
  seenAt: number;
  seenAwake: number | null;
  weight: number;
}

/** What the queue is called in what is said of it. */
const NOUN = "the queue";

/** What reads the state of the queue: the jobs that live now, and what past ones taught. Inside an act only. */
export interface QueueReads {
  waiting(): StoredJob[];
  running(): StoredRunningJob[];
  containers(): ContainerRow[];
  stops(): Map<number, StopState>;
  past(task: string): Past;
  servedAt(lane: Lane, session: number): number | null;
  refusals(): HeldRefusal[];
  finishedSince(since: number): Finished[];
  finishedSteps(since: number, most: number): Map<number, FinishedStep[]>;
}

/**
 * What only looks at the queue: it writes nothing. A file replaced under it is read as it lies now. Its acts are read
 * acts: the queue keeps its journal in a file (not WAL), so a reading holds a shared lock for the milliseconds it lasts,
 * which a writer waits for.
 */
export interface QueueReading extends QueueReads {
  /** One act: the lock is taken within what `attempt` allows, and `work` reads inside it. */
  readAct<T>(attempt: Attempt, work: () => T): T;
  close(): void;
}

/** The reads that every connection to the queue has, whatever it does besides: the one home of each read. */
class QueueReader implements QueueReading {
  protected readonly connection: Connection;

  constructor(connection: Connection) {
    this.connection = connection;
  }

  /** What the act in progress reads and writes with. */
  protected get db(): Handle {
    return this.connection.handle;
  }

  readAct<T>(attempt: Attempt, work: () => T): T {
    return this.connection.said(() => this.connection.read(attempt, work));
  }

  /** Lets the file go, for good: a store is closed once, when its command ends. */
  close(): void {
    this.connection.close();
  }

  waiting(): StoredJob[] {
    return this.#withContainers(
      this.db
        .query<Row<StoredJob>, []>(
          `select ${this.#jobColumns()} from job where started_at is null order by id`,
        )
        .all()
        .map(jobOf),
    );
  }

  running(): StoredRunningJob[] {
    return this.#withContainers(
      this.db
        .query<Row<StoredRunningJob>, []>(
          `select ${this.#jobColumns()}, cost from job where started_at is not null order by id`,
        )
        .all()
        .map(jobOf),
    );
  }

  /** The columns of a job; the late ones read as null on a queue that no writer of this version has upgraded. */
  #jobColumns(): string {
    const [queued = UNREAD, started = UNREAD] = this.#lateColumns(JOB_LATE);
    return `id, pid, born, session, class, task, line, folder, content, priority,
      default_cost as defaultCost, given_cost as weight, timeout, queued_at as queuedAt,
      ${queued} as queuedAwake, started_at as startedAt, ${started} as startedAwake,
      command_pid as commandPid, command_born as commandBorn`;
  }

  /**
   * What reads the late columns of a table: each column, or null for each that the table lacks. The one rule for a
   * missing column, for every reader: a reader cannot add it.
   */
  #lateColumns({ table, columns }: LateColumns): string[] {
    const present = columnsOf(this.db, table);
    return columns.map(([name]) => (present.has(name) ? name : UNREAD));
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
    return this.db
      .query<ContainerRow, []>(
        `select job_id as jobId, kind, value, wrapper_pid as wrapperPid, wrapper_born as wrapperBorn,
           command_pid as commandPid, command_born as commandBorn, started_at as startedAt
         from job_container`,
      )
      .all();
  }

  /** When this lane last served this session, null if it never did. */
  servedAt(lane: Lane, session: number): number | null {
    const row = this.db
      .query<{ at: number }, [string, number]>(
        "select at from served where lane = ? and session = ?",
      )
      .get(lane, session);
    return row?.at ?? null;
  }

  /** Every refusal that is written down, one that is forgotten included: the domain tells them apart. */
  refusals(): HeldRefusal[] {
    // A queue that no writer of this version has upgraded has no refusal.
    if (!isMade(this.db, "refusal")) return [];
    return this.db
      .query<RefusalRow, []>(
        `select lane, session, command_id as commandId, since_at as sinceAt, since_awake as sinceAwake,
           seen_at as seenAt, seen_awake as seenAwake, weight
         from refusal`,
      )
      .all()
      .map(({ sinceAt, sinceAwake, seenAt, seenAwake, ...row }) => ({
        ...row,
        since: { wall: sinceAt, awake: sinceAwake },
        seen: { wall: seenAt, awake: seenAwake },
      }));
  }

  /** The stops that are written down, by job. One statement when there is none, which is nearly always. */
  stops(): Map<number, StopState> {
    if (this.db.query("select 1 from job_stop limit 1").get() === null) return new Map();
    return new Map(
      this.db
        .query<StopRow, []>(this.#selectStops())
        .all()
        .map((row) => [row.id, stopOf(row)]),
    );
  }

  /** The stop of one job, when one is written down. */
  stop(id: number): StopState | undefined {
    const row = this.db.query<StopRow, [number]>(`${this.#selectStops()} where job_id = ?`).get(id);
    return row ? stopOf(row) : undefined;
  }

  #selectStops(): string {
    const [termAwake = UNREAD, killAwake = UNREAD, found = UNREAD] = this.#lateColumns(STOP_LATE);
    return `select job_id as id, term_at as termAt, ${termAwake} as termAwake, kill_at as killAt,
      ${killAwake} as killAwake, ${found} as found from job_stop`;
  }

  /** What the last runs of a task, and of commands of its kind, taught. */
  past(task: string): Past {
    return storedPastOf(this.db, task);
  }

  /**
   * What jobs finished since `since` (epoch milliseconds), inside a transaction. Reads only: no history is none. Each
   * time comes with both clocks, the awake one null for a row that has none: the choice is `duration`'s.
   */
  finishedSince(since: number): Finished[] {
    if (!isMade(this.db, "history")) return [];
    const [waitedAwake = UNREAD, ranAwake = UNREAD] = this.#lateColumns(HISTORY_LATE);
    return this.db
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
    if (!isMade(this.db, SESSION.table)) return steps;
    const [, ranAwake = UNREAD] = this.#lateColumns(HISTORY_LATE);
    // The sessions of the rows from the first one of the window on, then for each the newest `most` of its own,
    // newest first: the index of `history_session` ends each walk after `most` rows, so no step is numbered to
    // be left out, and none is joined to find who it belongs to. That first id bounds both, so that neither walks
    // what is older. A `+` keeps SQLite from walking a table or an index whole, in the order of the column, to
    // spare itself a search or a sort.
    const first =
      this.db
        .query<{ first: number | null }, [number]>(
          "select min(+id) as first from history where at >= ?",
        )
        .get(since)?.first ?? null;
    // An empty window: no session has a step, and none is listed to find that out.
    if (first === null) return steps;
    const sessions = this.db
      .query<{ session: number }, [number]>(
        `select distinct +session as session from ${SESSION.table} where id >= ?`,
      )
      .all(first);
    const newest = this.db.query<StepRow, [number, number, number, number]>(
      `select h.class, h.outcome, h.ran, ${ranAwake} as ranAwake, h.at
       from ${SESSION.table} s join history h on h.id = s.id
       where s.session = ?1 and s.id >= ?2 and h.outcome != 'kept' and h.at >= ?3
       order by s.id desc limit ?4`,
    );
    for (const { session } of sessions) {
      const own = newest
        .all(session, first, since, most)
        .map(({ ran, ranAwake: awake, ...step }) => ({
          ...step,
          ran: ran === null ? null : { wall: ran, awake },
        }));
      if (own.length > 0) steps.set(session, own);
    }
    return steps;
  }
}

/** A reading of the queue: Factory of the one kind of connection that never writes. */
export function openReading(
  path: string,
  connections: Connections,
  busy: BusyAdvice,
): QueueReading {
  return new QueueReader(
    connections.open(path, {
      noun: NOUN,
      mode: "read",
      busy,
      schema: QUEUE_SCHEMA,
      create: false,
    }),
  );
}

/** The state of the queue, written: what decides and ends the jobs, in acts that are exclusive. */
export class QueueStore extends QueueReader {
  /**
   * `create` is for the life of the store: a store that writes makes the queue only when it is `menisk run`'s.
   * Any other command opens the queue that is there, and where there is none it works on an empty one that is
   * never written to disk, so that what it writes (the memory of the update check, a sweep that has nothing to
   * sweep) is lost with the process, and the queue is still made by the first `menisk run` only.
   */
  constructor(path: string, connections: Connections, { create = true } = {}) {
    super(
      connections.open(path, {
        noun: NOUN,
        mode: "write",
        busy: "none",
        schema: QUEUE_SCHEMA,
        create,
      }),
    );
  }

  /** One act: exclusive, the one process at a time, so that what is read inside stays true until its end. */
  writeAct<T>(attempt: Attempt, work: () => T): T {
    return this.connection.said(() => this.connection.write(attempt, work));
  }

  /** Whether a queue lies where the store looked: the store is opened to say so, with no lock beyond the open, and none is made. */
  hasQueue(): boolean {
    return this.connection.said(() => this.connection.hasFile());
  }

  add({ task, line, priority, ...job }: NewJob): number {
    const { lastInsertRowid } = this.db
      .query(
        `insert into job (pid, born, session, class, task, line, folder, content, priority,
           default_cost, given_cost, timeout, queued_at, queued_awake)
         values ($pid, $born, $session, $class, $task, $line, $folder, $content, $priority,
           $defaultCost, $weight, $timeout, $queuedAt, $queuedAwake)`,
      )
      .run({ ...job, task: task.text, line: line.text, priority: priority ? 1 : 0 });
    return Number(lastInsertRowid);
  }

  /**
   * Where the processes of a job are kept together, for as long as the job is: on the row of the `menisk run` that
   * watches it, when the queue has one.
   */
  holdContainer(held: HeldContainer): void {
    const { container, wrapper, command, startedAt } = held;
    const id = this.#rowOf(wrapper);
    if (id === undefined) return;
    this.db
      .query(
        `insert or replace into job_container
           (job_id, kind, value, wrapper_pid, wrapper_born, command_pid, command_born, started_at)
         values (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        container.kind,
        textOf({ pid: container.id, born: container.born }),
        wrapper.pid,
        wrapper.born,
        command.pid,
        command.born,
        startedAt,
      );
  }

  /** The rows of jobs that an older menisk freed: nothing holds them. */
  forgetOrphanContainers(): void {
    this.db.query("delete from job_container where job_id not in (select id from job)").run();
    this.db.query("delete from job_stop where job_id not in (select id from job)").run();
  }

  start(id: number, cost: number, at: Reading): void {
    this.db
      .query("update job set started_at = ?, started_awake = ?, cost = ? where id = ?")
      .run(at.wall, at.awake, cost, id);
  }

  serve(lane: Lane, session: number, at: number): void {
    this.db
      .query("insert or replace into served (lane, session, at) values (?, ?, ?)")
      .run(lane, session, at);
  }

  keepRefusal({ lane, session, commandId, since, seen, weight }: HeldRefusal): void {
    this.db
      .query(
        `insert or replace into refusal
           (lane, session, command_id, since_at, since_awake, seen_at, seen_awake, weight)
         values (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(lane, session, commandId, since.wall, since.awake, seen.wall, seen.awake, weight);
  }

  endRefusal({ lane, session, commandId }: RefusalKey): void {
    this.db
      .query("delete from refusal where lane = ? and session = ? and command_id = ?")
      .run(lane, session, commandId);
  }

  /**
   * The row of a run (`rowOf`), undefined when the queue has none. Every write on the row of a run finds it here, in
   * the transaction that writes: an id read earlier may be another row's, in another file.
   */
  #rowOf(run: ProcessIdentity): number | undefined {
    const rows = this.db
      .query<ProcessIdentity & { id: number }, []>("select id, pid, born from job")
      .all();
    return rowOf(rows, run)?.id;
  }

  /** The place of a job is also the one of its command, which may outlive its `menisk run`. */
  holdFor(run: ProcessIdentity, command: ProcessIdentity): void {
    const id = this.#rowOf(run);
    if (id === undefined) return;
    this.db
      .query("update job set command_pid = ?, command_born = ? where id = ?")
      .run(command.pid, command.born, id);
  }

  /** A run takes its own row out. */
  leave(run: ProcessIdentity): void {
    const id = this.#rowOf(run);
    if (id !== undefined) this.remove(id);
  }

  remove(id: number): void {
    this.db.query("delete from job where id = ?").run(id);
    this.db.query("delete from job_container where job_id = ?").run(id);
    this.db.query("delete from job_stop where job_id = ?").run(id);
  }

  /**
   * The one writer of the record of a stop, whoever makes it (`merged`): what changes nothing is not written. False
   * when the run has no row, so that nothing holds the stop.
   */
  keepStop(run: ProcessIdentity, news: StopState): boolean {
    const id = this.#rowOf(run);
    if (id === undefined) return false;
    const next = merged(this.stop(id), news);
    if (!next) return true;
    const { asked, killDue, found } = next;
    this.db
      .query(
        `insert or replace into job_stop (job_id, term_at, term_awake, kill_at, kill_awake, found)
         values ($id, $asked, $askedAwake, $killAt, $killAwake, $found)`,
      )
      .run({
        id,
        asked: asked.wall,
        askedAwake: asked.awake,
        killAt: killDue?.wall ?? null,
        killAwake: killDue?.awake ?? null,
        found: found.map(textOf).join("\n"),
      });
    return true;
  }

  /** The row of a run with its stop, undefined when the queue has none: another process may have ended its place. */
  rowStop(run: ProcessIdentity): { stop: StopState | undefined } | undefined {
    const id = this.#rowOf(run);
    return id === undefined ? undefined : { stop: this.stop(id) };
  }

  saveRun({ text: task }: Task, { peak, passed }: Run): void {
    this.db
      .query("insert into run (task, shape, peak, passed) values (?, ?, ?, ?)")
      .run(task, shapeOf(task), peak, passed ? 1 : 0);
    this.db
      .query(
        `delete from run where task = $task and id not in
           (select id from run where task = $task order by id desc limit $kept)`,
      )
      .run({ task, kept: REMEMBERED_RUNS });
  }

  /**
   * One insert and the forgetting of what is older than the memory of the days, in an act of its own: what decides
   * or ends a job never depends on it. A `kept` job gets the time its command usually takes, on each clock.
   */
  remember(job: Remembered, now: number): void {
    runEach(this.db, HISTORY);
    addLate(this.db, HISTORY_LATE);
    const { session, strain, pressureAtStart, waited, ran: lived, task, ...finished } = job;
    const ran = job.outcome === "kept" ? this.#usualRun(task.text) : lived;
    const { lastInsertRowid } = this.db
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
    SESSION.write(this.db, lastInsertRowid, { session });
    if (strain) this.#rememberStrain(lastInsertRowid, strain);
    if (pressureAtStart) START.write(this.db, lastInsertRowid, { pressure: pressureAtStart });
    this.db.query("delete from history where at < ?").run(now - HISTORY_LIFE);
    for (const { prune } of ANNEX_TABLES) this.db.run(prune);
  }

  #rememberStrain(id: number | bigint, { above, pressureAtPeak }: Strain): void {
    STRAIN.write(this.db, id, { above, pressure: pressureAtPeak ?? null });
  }

  /** Inside a transaction. Reads only: a store that never asked has no table, and this does not make one. */
  updateCheck(): UpdateCheck | undefined {
    if (!isMade(this.db, "update_check")) return undefined;
    return (
      this.db
        .query<UpdateCheck, []>("select asked_at as askedAt, latest from update_check")
        .get() ?? undefined
    );
  }

  /** Inside a transaction. A question without an answer keeps the last answer. */
  saveUpdateCheck(askedAt: number, latest: string | null): void {
    runEach(this.db, UPDATE_CHECK);
    this.db
      .query(
        `insert into update_check (id, asked_at, latest) values (1, $askedAt, $latest)
         on conflict (id) do update set asked_at = excluded.asked_at,
           latest = coalesce(excluded.latest, latest)`,
      )
      .run({ askedAt, latest });
  }

  /**
   * The median of the last passes of a task, on each clock on its own: the calendar one is known whenever a pass ran,
   * the awake one only from the passes that read it. Null when no pass ran.
   */
  #usualRun(task: string): Span | null {
    const times = this.db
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
    const pass = this.db
      .query("select 1 from pass where content = ? and at > ?")
      .get(content, now - PASS_LIFE);
    return pass !== null;
  }

  savePass(content: string, now: number): void {
    this.db.query("insert or replace into pass (content, at) values (?, ?)").run(content, now);
    this.db.query("delete from pass where at <= ?").run(now - PASS_LIFE);
  }

  forgetPass(content: string): void {
    this.db.query("delete from pass where content = ?").run(content);
  }
}

/** Whether a table exists: a table made by the first write that needs it is no error for who only reads. */
function isMade(db: Handle, table: string): boolean {
  return (
    db.query("select 1 from sqlite_master where type = 'table' and name = ?").get(table) !== null
  );
}

/** What the runs of a task taught: nothing from a file with no `run` table (empty, or made by something else). */
function storedPastOf(db: Handle, task: string): Past {
  return isMade(db, "run") ? pastIn(db, task) : NO_PAST;
}

function pastIn(db: Handle, task: string): Past {
  const plain = plainOf(task);
  return {
    own: runsIn(db, task),
    behind: plain === undefined ? [] : runsIn(db, plain),
    alike: hasShape(db) ? alikeIn(db, task) : [],
  };
}

/** Whether the queue knows the kind of a run: one made by an older menisk, read before any writer upgraded it, does not. */
function hasShape(db: Handle): boolean {
  return db.query("select 1 from pragma_table_info('run') where name = 'shape'").get() !== null;
}

function toRuns(rows: { peak: number; passed: number }[]): Run[] {
  return rows.map(({ peak, passed }) => ({ peak, passed: passed === 1 }));
}

function runsIn(db: Handle, task: string): Run[] {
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

function alikeIn(db: Handle, task: string): Run[] {
  return toRuns(
    db
      .query<{ peak: number; passed: number }, [string, number]>(ALIKE_RUNS)
      .all(shapeOf(task), REMEMBERED_RUNS),
  );
}
