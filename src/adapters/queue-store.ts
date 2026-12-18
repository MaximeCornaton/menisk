import type { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { REMEMBERED_RUNS, type Run } from "../domain/estimate.ts";
import { type Finished, HISTORY_LIFE, USUAL_RUNS, usual } from "../domain/history.ts";
import { PASS_LIFE } from "../domain/pass.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import type { Lane } from "../domain/queue.ts";
import {
  asUnsupported,
  fileIdOf,
  isBusy,
  isDeleted,
  openDatabase,
  readDatabase,
  refuseUnwritable,
} from "./database.ts";
import { NoAnswer } from "./no-answer.ts";

const SCHEMA = `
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
  -- The processes of a running job that live, as its menisk run last saw them: a table of its own, which an
  -- older menisk does not know and does not clean (it deletes a job without it): remove does.
  create table if not exists job_tree (
    job_id integer not null, pid integer not null, born text not null, primary key (job_id, pid, born)
  ) strict;
  create table if not exists served (
    lane text not null, session integer not null, at integer not null, primary key (lane, session)
  ) strict;
  create table if not exists run (
    id integer primary key autoincrement, task text not null, peak real not null,
    passed integer not null
  ) strict;
  create index if not exists run_task on run (task);
  create table if not exists pass (content text primary key, at integer not null) strict;
`;

/**
 * What a job lived, for the days. Created by the first write of a history, in a transaction of its own:
 * what decides or ends a job never depends on it. Apart from run, which an older menisk still writes and
 * prunes to 10 per command: history is pruned by age, and nothing of it changes how a job is estimated.
 * The session of a row is in a table of its own: the processes that wrote `history` before it do not
 * know it, and a column added to their table would be a change of what they run on.
 */
const HISTORY = `
  create table if not exists history (
    id integer primary key autoincrement, at integer not null, task text not null,
    class text not null, lane text not null, outcome text not null,
    waited integer not null, ran integer, peak real, estimate real not null
  ) strict;
  create index if not exists history_at on history (at);
  create index if not exists history_task on history (task);
  create table if not exists history_session (
    id integer primary key, session integer not null
  ) strict;
`;

const JOB_COLUMNS = `
  id, pid, born, session, class, task, line, folder, content, priority,
  default_cost as defaultCost, given_cost as givenCost, timeout, queued_at as queuedAt,
  started_at as startedAt, command_pid as commandPid, command_born as commandBorn`;

/** Its own identity is the one of the `menisk run` that waits for it. */
export interface NewJob extends ProcessIdentity {
  session: number;
  class: string;
  /** Jobs of one task share their memory history. */
  task: string;
  line: string;
  folder: string;
  /** What a pass of this job would prove, null when a pass is not kept. */
  content: string | null;
  priority: boolean;
  defaultCost: number;
  givenCost: number | null;
  /** Minutes of run time. */
  timeout: number;
  queuedAt: number;
}

/** What a finished job leaves. */
export interface Remembered extends Finished {
  task: string;
  /** The coding agent process the job came from. */
  session: number;
}

export interface StoredJob extends NewJob {
  id: number;
  /** Epoch milliseconds, null while it waits. */
  startedAt: number | null;
  /** The command itself, null until it is started. */
  command: ProcessIdentity | null;
  /** The processes the job had when its `menisk run` last looked: the command and what was below it. */
  tree: ProcessIdentity[];
}

export interface StoredRunningJob extends StoredJob {
  startedAt: number;
  cost: number;
}

type Row<J extends StoredJob> = Omit<J, "priority" | "command" | "tree"> & {
  priority: number;
  commandPid: number | null;
  commandBorn: string | null;
};

function jobOf<J extends StoredJob>(
  { priority, commandPid, commandBorn, ...row }: Row<J>,
  trees: ReadonlyMap<number, ProcessIdentity[]>,
) {
  const command =
    commandPid === null || commandBorn === null ? null : { pid: commandPid, born: commandBorn };
  return { ...row, priority: priority === 1, command, tree: trees.get(row.id) ?? [] };
}

/** The state of the queue: the jobs that live now, and what past ones taught. */
export class QueueStore {
  readonly #path: string;
  #opened: Database | undefined;
  #file: string | undefined;

  constructor(path: string) {
    this.#path = path;
  }

  /** Opened by the first transaction, which says when the database is busy. */
  get #db(): Database {
    if (!this.#opened) {
      this.#opened = openDatabase(this.#path, SCHEMA);
      this.#file = fileIdOf(this.#path);
    }
    return this.#opened;
  }

  /**
   * One process at a time: what is read inside stays true until the end. When the file was deleted,
   * the next transaction opens a new one.
   */
  transaction<T>(work: () => T): T {
    if (this.#opened && fileIdOf(this.#path) !== this.#file) this.#lost();
    try {
      return this.#db.transaction(work).exclusive();
    } catch (error) {
      if (isBusy(error)) throw new NoAnswer("the queue is busy", { cause: error });
      if (!isDeleted(error)) throw asUnsupported(error);
      return this.#lost(error);
    }
  }

  #lost(cause?: unknown): never {
    this.close();
    throw new NoAnswer("the queue was deleted", { cause });
  }

  add(job: NewJob): number {
    const { lastInsertRowid } = this.#db
      .query(
        `insert into job (pid, born, session, class, task, line, folder, content, priority,
           default_cost, given_cost, timeout, queued_at)
         values ($pid, $born, $session, $class, $task, $line, $folder, $content, $priority,
           $defaultCost, $givenCost, $timeout, $queuedAt)`,
      )
      .run({ ...job, priority: job.priority ? 1 : 0 });
    return Number(lastInsertRowid);
  }

  jobs(): StoredJob[] {
    const trees = this.#trees();
    return this.#db
      .query<Row<StoredJob>, []>(`select ${JOB_COLUMNS} from job`)
      .all()
      .map((row) => jobOf(row, trees));
  }

  waiting(): StoredJob[] {
    return this.#db
      .query<Row<StoredJob>, []>(
        `select ${JOB_COLUMNS} from job where started_at is null order by id`,
      )
      .all()
      .map((row) => jobOf(row, new Map()));
  }

  running(): StoredRunningJob[] {
    const trees = this.#trees();
    return this.#db
      .query<Row<StoredRunningJob>, []>(
        `select ${JOB_COLUMNS}, cost from job where started_at is not null order by id`,
      )
      .all()
      .map((row) => jobOf(row, trees));
  }

  #trees(): Map<number, ProcessIdentity[]> {
    const rows = this.#db
      .query<{ jobId: number; pid: number; born: string }, []>(
        "select job_id as jobId, pid, born from job_tree",
      )
      .all();
    return new Map(
      Map.groupBy(rows, (row) => row.jobId)
        .entries()
        .map(([id, group]) => [id, group.map(({ pid, born }) => ({ pid, born }))]),
    );
  }

  isWaiting(id: number): boolean {
    return this.#db.query("select 1 from job where id = ? and started_at is null").get(id) !== null;
  }

  start(id: number, lane: Lane, cost: number, at: number): void {
    this.#db.query("update job set started_at = ?, cost = ? where id = ?").run(at, cost, id);
    this.#db
      .query(
        `insert or replace into served (lane, session, at)
         select ?, session, started_at from job where id = ?`,
      )
      .run(lane, id);
  }

  /** The place of a job is also the one of its command, which may outlive its `menisk run`. */
  holdFor(id: number, command: ProcessIdentity): void {
    this.#db
      .query("update job set command_pid = ?, command_born = ? where id = ?")
      .run(command.pid, command.born, id);
  }

  /** Replaces what is known of the processes of a running job: those that live now. */
  holdTree(id: number, tree: readonly ProcessIdentity[]): void {
    this.#db.query("delete from job_tree where job_id = ?").run(id);
    const insert = this.#db.query(
      "insert or ignore into job_tree (job_id, pid, born) values (?, ?, ?)",
    );
    for (const { pid, born } of tree) insert.run(id, pid, born);
  }

  /** When this lane last started a job of this session, null if it never did. */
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
    // Also what an older menisk left of the jobs it deleted: it does not know this table.
    this.#db.query("delete from job_tree where job_id not in (select id from job)").run();
  }

  /** The last runs of a task. */
  runs(task: string): Run[] {
    return runsIn(this.#db, task);
  }

  saveRun(task: string, { peak, passed }: Run): void {
    this.#db
      .query("insert into run (task, peak, passed) values (?, ?, ?)")
      .run(task, peak, passed ? 1 : 0);
    this.#db
      .query(
        `delete from run where task = $task and id not in
           (select id from run where task = $task order by id desc limit $kept)`,
      )
      .run({ task, kept: REMEMBERED_RUNS });
  }

  /**
   * In a transaction of its own, one insert and the forgetting of what is older than the memory of the
   * days. A `kept` job gets the time its command usually takes.
   */
  remember(job: Remembered, now: number): void {
    this.transaction(() => {
      this.#db.run(HISTORY);
      const ran = job.outcome === "kept" ? this.#usualRun(job.task) : job.ran;
      const { session, ...finished } = job;
      const { lastInsertRowid } = this.#db
        .query(
          `insert into history (at, task, class, lane, outcome, waited, ran, peak, estimate)
           values ($now, $task, $class, $lane, $outcome, $waited, $ran, $peak, $estimate)`,
        )
        .run({ ...finished, ran, now });
      this.#db
        .query("insert into history_session (id, session) values (?, ?)")
        .run(lastInsertRowid, session);
      this.#db.query("delete from history where at < ?").run(now - HISTORY_LIFE);
      this.#db.query("delete from history_session where id not in (select id from history)").run();
    });
  }

  /** What jobs finished since `since` (epoch milliseconds), inside a transaction. */
  finishedSince(since: number): Finished[] {
    this.#db.run(HISTORY);
    return this.#db
      .query<Finished, [number]>(
        "select class, lane, outcome, waited, ran, peak, estimate from history where at >= ?",
      )
      .all(since);
  }

  #usualRun(task: string): number | null {
    const times = this.#db
      .query<{ ran: number }, [string, number]>(
        `select ran from history where task = ? and outcome = 'passed' and ran is not null
         order by id desc limit ?`,
      )
      .all(task, USUAL_RUNS);
    return usual(times.map(({ ran }) => ran));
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
 * The last runs of a task, for who must not wait: it fails when the queue is busy. No file is no
 * history, as on a new machine where nothing has run yet: the first `menisk run` makes it.
 */
export function readRuns(path: string, task: string): Run[] {
  if (!existsSync(path)) {
    refuseUnwritable(path);
    return [];
  }
  const db = readDatabase(path);
  try {
    return runsIn(db, task);
  } catch (error) {
    throw asUnsupported(error);
  } finally {
    db.close();
  }
}

function runsIn(db: Database, task: string): Run[] {
  return db
    .query<{ peak: number; passed: number }, [string]>(
      "select peak, passed from run where task = ? order by id",
    )
    .all(task)
    .map(({ peak, passed }) => ({ peak, passed: passed === 1 }));
}
