import { Database } from "bun:sqlite";

/**
 * The database layer of Menisk before `history` (`HISTORY_V1` is what v0.1.1 made of it), frozen: the schema and the statements of
 * `src/adapters/queue-store.ts` at commit d3fe70e, which the installed binary still runs. Never
 * update it to follow the sources: it is the other process the new one must live beside.
 * Its schemas are scripts, run on a `Database` of Bun as that program ran them: the door of this one refuses a script.
 */
export const SCHEMA_V1 = `
  create table if not exists job (
    id integer primary key autoincrement, pid integer not null, born text not null,
    session integer not null, class text not null, task text not null, line text not null,
    folder text not null, content text, priority integer not null, default_cost real not null,
    given_cost real, timeout real not null, queued_at integer not null, started_at integer, cost real,
    command_pid integer, command_born text
  ) strict;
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
`;

/** What v0.1.1 added, made by the first write of a history: the oldest queue a current program still opens. */
export const HISTORY_V1 = `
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

const KEPT_RUNS = 10;
const PASS_LIFE = 24 * 3_600_000;

/** The old binary, on a file it opens as it did: the schema in an exclusive transaction. */
export class OldMenisk {
  readonly db: Database;

  constructor(path: string) {
    this.db = new Database(path, { strict: true });
    this.db.run("pragma busy_timeout = 10000");
    this.db.transaction(() => this.db.run(SCHEMA_V1)).exclusive();
  }

  /** A job queued, as `menisk run` of that time did. */
  queue(task: string, queuedAt: number): number {
    const { lastInsertRowid } = this.db
      .query(
        `insert into job (pid, born, session, class, task, line, folder, content, priority,
           default_cost, given_cost, timeout, queued_at)
         values (1, 'then', 100, 'tests', $task, 'run', '/', null, 0, 1, null, 30, $queuedAt)`,
      )
      .run({ task, queuedAt });
    return Number(lastInsertRowid);
  }

  start(id: number, at: number): void {
    this.db.query("update job set started_at = ?, cost = 1 where id = ?").run(at, id);
  }

  /** What ends a job, in one transaction. */
  finish(id: number, task: string, peak: number, passed: boolean, content?: string): void {
    this.db
      .transaction(() => {
        this.db.query("delete from job where id = ?").run(id);
        this.db
          .query("insert into run (task, peak, passed) values (?, ?, ?)")
          .run(task, peak, passed ? 1 : 0);
        this.db
          .query(
            `delete from run where task = $task and id not in
               (select id from run where task = $task order by id desc limit $kept)`,
          )
          .run({ task, kept: KEPT_RUNS });
        if (content) {
          this.db.query("insert or replace into pass (content, at) values (?, ?)").run(content, 5);
          this.db.query("delete from pass where at <= ?").run(5 - PASS_LIFE);
        }
      })
      .exclusive();
  }

  runs(task: string): { peak: number; passed: number }[] {
    return this.db
      .query<{ peak: number; passed: number }, [string]>(
        "select peak, passed from run where task = ? order by id",
      )
      .all(task);
  }

  waiting(): { id: number; task: string }[] {
    return this.db
      .query<{ id: number; task: string }, []>(
        "select id, task from job where started_at is null order by id",
      )
      .all();
  }

  running(): { id: number }[] {
    return this.db
      .query<{ id: number }, []>("select id from job where started_at is not null")
      .all();
  }

  hasPassed(content: string): boolean {
    return (
      this.db
        .query("select 1 from pass where content = ? and at > ?")
        .get(content, 5 - PASS_LIFE) !== null
    );
  }

  close(): void {
    this.db.close();
  }
}
