/**
 * The shape of `queue.db`: its tables, the columns added since, and the tables beside `history`, with what every part
 * that reads them does alike.
 */
import type { Pressure } from "../../domain/queue.ts";
import { REMOVED_PER_WRITE, type Window } from "../../domain/retention.ts";
import type { Handle, Schema, Statements } from "../connections.ts";

/** The handle of the act in progress: a part is made with it, and asks it at each statement. */
export type Db = () => Handle;

/** The SQL of a stamp that is recent (`recentWindow`): its column, and the parameters the bounds are bound to. */
export const recentSql = (column: string, since: string, until: string) =>
  `${column} > ${since} and ${column} <= ${until}`;

/** The tables whose rows time removes, each with its key. */
const STAMPED = { history: "id", pass: "content" } as const;

/**
 * Removes rows that are no longer recent, `REMOVED_PER_WRITE` at most: the expired ones first, the oldest first, then
 * those dated ahead. Two searches under one limit and never an `or`, which would read the whole table: `history` has
 * an index on `at`, and `pass`, which holds the checks of about a day, is read whole.
 */
export function removeStale(
  db: Handle,
  table: keyof typeof STAMPED,
  { since, until }: Window,
): void {
  const key = STAMPED[table];
  db.query(
    `delete from ${table} where ${key} in (
       select ${key} from (select ${key} from ${table} where at <= ?1 order by at limit ?3)
       union all
       select ${key} from (select ${key} from ${table} where at > ?2 order by at limit ?3)
       limit ?3)`,
  ).run(since, until, REMOVED_PER_WRITE);
}

/** What a late column is read as where a queue has not been upgraded: a missing column reads as null, everywhere. */
export const UNREAD = "null";

/**
 * What a run is the kind of (`shapeOf`), null for a run an older menisk wrote, which does not know the column: they
 * are pruned as any run of their command (`rememberedIds` in `runs.ts`). Its one home is this step of
 * `QUEUE_SCHEMA`, which the first act of every queue store's write connection and the empty queue that stands in for
 * none run (a read connection makes nothing and runs no step): `create table if not exists` cannot add a column, and
 * a reader that meets a queue without it reads no kind.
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
export interface LateColumns {
  table: string;
  columns: readonly (readonly [name: string, type: "integer" | "text"])[];
}
export const JOB_LATE: LateColumns = {
  table: "job",
  columns: [
    ["queued_awake", "integer"],
    ["started_awake", "integer"],
    ["view", "text"],
  ],
};
/** `found` is what the looks of a stop found, one process a line (`textOf`): the next step may be another process's. */
export const STOP_LATE: LateColumns = {
  table: "job_stop",
  columns: [
    ["term_awake", "integer"],
    ["kill_awake", "integer"],
    ["found", "text"],
  ],
};
export const HISTORY_LATE: LateColumns = {
  table: "history",
  columns: [
    ["waited_awake", "integer"],
    ["ran_awake", "integer"],
    ["peaked_awake", "integer"],
  ],
};

/** The columns of a table that exist, none for a table that does not (history is made by its first write). */
export function columnsOf(db: Handle, table: string): Set<string> {
  return new Set(
    db
      .query<{ name: string }, [string]>("select name from pragma_table_info(?)")
      .all(table)
      .map(({ name }) => name),
  );
}

/**
 * What reads the late columns of a table: each column, or null for each that the table lacks. The one rule for a
 * missing column, for every reader: a reader cannot add it.
 */
export function readableColumns(db: Handle, { table, columns }: LateColumns): string[] {
  const present = columnsOf(db, table);
  return columns.map(([name]) => (present.has(name) ? name : UNREAD));
}

/** Whether a table exists: a table made by the first write that needs it is no error for who only reads. */
export function isMade(db: Handle, table: string): boolean {
  return (
    db.query("select 1 from sqlite_master where type = 'table' and name = ?").get(table) !== null
  );
}

/** Adds the late columns that a table lacks, if the table exists. Idempotent. */
export function addLate(db: Handle, { table, columns }: LateColumns) {
  const present = columnsOf(db, table);
  if (present.size === 0) return;
  for (const [name, type] of columns) {
    if (!present.has(name)) db.run(`alter table ${table} add column ${name} ${type}`);
  }
}

function addLateColumns(db: Handle): void {
  for (const added of [JOB_LATE, STOP_LATE, HISTORY_LATE]) addLate(db, added);
}

/**
 * The `lane` of the rows this version reads and writes. The column is of the time of two queues, and what an older
 * program reads under this value are the turns of its large jobs, the only ones that can wait for each other: so both
 * read the same dates. It is never dropped, an older menisk waits on it. Also what `history.lane`, `not null`, takes.
 */
export const LANE_IN_STORE = "large";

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
  // The date each session is counted from, and what is refused and since when (`domain/refusal.ts`). The rows of
  // another lane than `LANE_IN_STORE` are an older menisk's, and left as they are.
  `create table if not exists served (
    lane text not null, session integer not null, at integer not null, primary key (lane, session)
  ) strict`,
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
 * prunes to 10 per command: history is pruned by time (`removeStale`), and nothing of it changes how a job is estimated.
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
export const SESSION = annex<{ session: number }>(
  "history_session",
  { session: "integer not null" },
  "session",
);

/** What the memory of a run did, for the decision on where the line of a runaway is. */
export const STRAIN = annex<{ above: number; pressure: Pressure | null }>("history_strain", {
  above: "integer not null",
  pressure: "text",
});

/** The pressure of the machine when a run started, to judge what starting past a refused job costs. */
export const START = annex<{ pressure: Pressure }>("history_start", { pressure: "text not null" });

/** Milliseconds of processor a run used, at least (`Running.processorTime`): a run where it is not known has no row. */
export const PROCESSOR = annex<{ used: number }>("history_processor", { used: "integer not null" });

/** Every table beside `history`: the one list that creates them, and that `remember` prunes. */
export const ANNEX_TABLES: readonly Annexed[] = [SESSION, STRAIN, START, PROCESSOR];

export const HISTORY: Statements = [
  ...HISTORY_ROW,
  ...ANNEX_TABLES.flatMap(({ create }) => create),
];

/**
 * When the latest version was last asked for, and what was answered: one row, in a table of its own that
 * an older menisk does not know. Created by the first write, in the same transaction.
 */
export const UPDATE_CHECK: Statements = [
  `create table if not exists update_check (
    id integer primary key check (id = 1), asked_at integer not null, latest text
  ) strict`,
];

/**
 * The mode chosen: one row, in a table of its own that an older menisk does not know. Created by the first
 * choice, in the same transaction.
 */
export const MODE: Statements = [
  `create table if not exists mode (
    id integer primary key check (id = 1), mode text not null, chosen_at integer not null
  ) strict`,
];

/** Whether the queue knows the kind of a run: one made by an older menisk, read before any writer upgraded it, does not. */
export function hasShape(db: Handle): boolean {
  return db.query("select 1 from pragma_table_info('run') where name = 'shape'").get() !== null;
}
