import type { Container } from "../../domain/container.ts";
import {
  identityIn,
  judges,
  ofTwoBoots,
  type ProcessIdentity,
  rowOf,
  textOf,
} from "../../domain/processes.ts";
import { merged, type StopState } from "../../domain/stop-record.ts";
import type { Jobs, JobsReading, StoredJob, StoredRunningJob } from "../../domain/stored-queue.ts";
import type { System } from "../../domain/system.ts";
import type { Handle } from "../connections.ts";
import { hash } from "../hash.ts";
import { type Db, JOB_LATE, readableColumns, STOP_LATE, UNREAD } from "./queue-schema.ts";

/** What tells a command line apart where its text must not be kept. */
export const commandIdOf = (task: string): string => hash(task);

/** The view a row was written in, null where its writer told none. */
interface Marked {
  view: string | null;
}

type Row<J extends StoredJob> = Omit<J, "priority" | "command" | "commandId" | "container"> &
  Marked & {
    priority: number;
    commandPid: number | null;
    commandBorn: string | null;
  };

function jobOf<J extends StoredJob>({ priority, commandPid, commandBorn, view, ...row }: Row<J>) {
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

/** The one select of the rows of `job`: each with the view it was written in. */
function rowsOf<Read extends Marked>(db: Handle, columns: string, where = ""): Read[] {
  const [, , view = UNREAD] = readableColumns(db, JOB_LATE);
  return db.query<Read, []>(`select ${columns}, ${view} as view from job ${where}`).all();
}

/**
 * The rows that this program can judge (`judges`). Who decides, sweeps, shows, or writes by a run, is given no other:
 * the pid of another view names a stranger here, or nothing.
 */
function judgedRows<Read extends Marked>(
  db: Handle,
  view: System["view"],
  columns: string,
  where?: string,
): Read[] {
  const mine = view();
  return rowsOf<Read>(db, columns, where).filter((row) => judges(mine, row.view));
}

/** The columns of a job; the late ones read as null on a queue that no writer of this version has upgraded. */
function jobColumns(db: Handle): string {
  const [queued = UNREAD, started = UNREAD] = readableColumns(db, JOB_LATE);
  return `id, pid, born, session, class, task, line, folder, content, priority,
    default_cost as defaultCost, given_cost as weight, timeout, queued_at as queuedAt,
    ${queued} as queuedAwake, started_at as startedAt, ${started} as startedAwake,
    command_pid as commandPid, command_born as commandBorn`;
}

/** Every row of `job_container`, a job that an older menisk deleted included. */
function containerRows(db: Handle): ContainerRow[] {
  return db
    .query<ContainerRow, []>(
      `select job_id as jobId, kind, value, wrapper_pid as wrapperPid, wrapper_born as wrapperBorn,
         command_pid as commandPid, command_born as commandBorn, started_at as startedAt
       from job_container`,
    )
    .all();
}

function withContainers<J extends StoredJob>(db: Handle, jobs: J[]): J[] {
  const held = new Map(containerRows(db).map((one) => [one.jobId, one]));
  return jobs.map((job) => {
    const row = held.get(job.id);
    return { ...job, container: row ? containerOf(row) : null };
  });
}

function selectStops(db: Handle): string {
  const [termAwake = UNREAD, killAwake = UNREAD, found = UNREAD] = readableColumns(db, STOP_LATE);
  return `select job_id as id, term_at as termAt, ${termAwake} as termAwake, kill_at as killAt,
    ${killAwake} as killAwake, ${found} as found from job_stop`;
}

/** The stop of one job, when one is written down. */
function stopIn(db: Handle, id: number): StopState | undefined {
  const row = db.query<StopRow, [number]>(`${selectStops(db)} where job_id = ?`).get(id);
  return row ? stopOf(row) : undefined;
}

/**
 * The row of a run (`rowOf`), undefined when the queue has none. Every write on the row of a run finds it here, in
 * the transaction that writes: an id read earlier may be another row's, in another file. Among the judged rows: two
 * views may give two runs the same pid and start.
 */
function rowIdOf(db: Handle, view: System["view"], run: ProcessIdentity): number | undefined {
  const rows = judgedRows<ProcessIdentity & Marked & { id: number }>(db, view, "id, pid, born");
  return rowOf(rows, run)?.id;
}

function removeIn(db: Handle, id: number): void {
  db.query("delete from job where id = ?").run(id);
  db.query("delete from job_container where job_id = ?").run(id);
  db.query("delete from job_stop where job_id = ?").run(id);
}

export function jobsReading(db: Db, view: System["view"]): JobsReading {
  return {
    waiting() {
      const where = "where started_at is null order by id";
      const rows = judgedRows<Row<StoredJob>>(db(), view, jobColumns(db()), where);
      return withContainers(db(), rows.map(jobOf));
    },
    running() {
      const columns = `${jobColumns(db())}, cost`;
      const where = "where started_at is not null order by id";
      const rows = judgedRows<Row<StoredRunningJob>>(db(), view, columns, where);
      return withContainers(db(), rows.map(jobOf));
    },
    stops() {
      // One statement when there is none, which is nearly always.
      if (db().query("select 1 from job_stop limit 1").get() === null) return new Map();
      return new Map(
        db()
          .query<StopRow, []>(selectStops(db()))
          .all()
          .map((row) => [row.id, stopOf(row)]),
      );
    },
  };
}

export function jobsStore(db: Db, view: System["view"]): Jobs {
  return {
    ...jobsReading(db, view),
    rowStop(run) {
      const id = rowIdOf(db(), view, run);
      return id === undefined ? undefined : { stop: stopIn(db(), id) };
    },
    add({ task, line, priority, ...job }) {
      // The weight goes in `given_cost`, which an older menisk already takes over its own estimate.
      const { lastInsertRowid } = db()
        .query(
          `insert into job (pid, born, session, class, task, line, folder, content, priority,
             default_cost, given_cost, timeout, queued_at, queued_awake, view)
           values ($pid, $born, $session, $class, $task, $line, $folder, $content, $priority,
             $defaultCost, $weight, $timeout, $queuedAt, $queuedAwake, $view)`,
        )
        .run({
          ...job,
          task: task.text,
          line: line.text,
          priority: priority ? 1 : 0,
          view: view() ?? null,
        });
      return Number(lastInsertRowid);
    },
    forgetEndedBoots({ born }) {
      const mine = view();
      const rows = rowsOf<Marked & { id: number; born: string }>(db(), "id, born");
      for (const row of rows) {
        if (!judges(mine, row.view) && ofTwoBoots(row.born, born)) removeIn(db(), row.id);
      }
    },
    holdContainer(held) {
      const { container, wrapper, command, startedAt } = held;
      const id = rowIdOf(db(), view, wrapper);
      if (id === undefined) return;
      db()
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
    },
    forgetOrphanContainers() {
      db().query("delete from job_container where job_id not in (select id from job)").run();
      db().query("delete from job_stop where job_id not in (select id from job)").run();
    },
    start(id, cost, at) {
      db()
        .query("update job set started_at = ?, started_awake = ?, cost = ? where id = ?")
        .run(at.wall, at.awake, cost, id);
    },
    holdFor(run, command) {
      const id = rowIdOf(db(), view, run);
      if (id === undefined) return;
      db()
        .query("update job set command_pid = ?, command_born = ? where id = ?")
        .run(command.pid, command.born, id);
    },
    leave(run) {
      const id = rowIdOf(db(), view, run);
      if (id !== undefined) removeIn(db(), id);
    },
    remove(id) {
      removeIn(db(), id);
    },
    keepStop(run, news) {
      const id = rowIdOf(db(), view, run);
      if (id === undefined) return false;
      const next = merged(stopIn(db(), id), news);
      if (!next) return true;
      const { asked, killDue, found } = next;
      db()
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
    },
  };
}
