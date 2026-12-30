import type { Container } from "../../domain/container.ts";
import { identityIn, type ProcessIdentity, rowOf, textOf } from "../../domain/processes.ts";
import { merged, type StopState } from "../../domain/stop-record.ts";
import type { Jobs, JobsReading, StoredJob, StoredRunningJob } from "../../domain/stored-queue.ts";
import type { Handle } from "../connections.ts";
import { hash } from "../hash.ts";
import { type Db, JOB_LATE, readableColumns, STOP_LATE, UNREAD } from "./queue-schema.ts";

/** What tells a command line apart where its text must not be kept. */
export const commandIdOf = (task: string): string => hash(task);

type Row<J extends StoredJob> = Omit<J, "priority" | "command" | "commandId" | "container"> & {
  priority: number;
  commandPid: number | null;
  commandBorn: string | null;
};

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

export interface ContainerRow {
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
 * the transaction that writes: an id read earlier may be another row's, in another file.
 */
function rowIdOf(db: Handle, run: ProcessIdentity): number | undefined {
  const rows = db
    .query<ProcessIdentity & { id: number }, []>("select id, pid, born from job")
    .all();
  return rowOf(rows, run)?.id;
}

function removeIn(db: Handle, id: number): void {
  db.query("delete from job where id = ?").run(id);
  db.query("delete from job_container where job_id = ?").run(id);
  db.query("delete from job_stop where job_id = ?").run(id);
}

/** The jobs of the file: what the port says of them, and the rows of their containers as the table holds them. */
export interface JobRows extends JobsReading {
  /** Every row, a job that an older menisk deleted included. */
  containers(): ContainerRow[];
}

export function jobsReading(db: Db): JobRows {
  return {
    containers: () => containerRows(db()),
    waiting() {
      return withContainers(
        db(),
        db()
          .query<Row<StoredJob>, []>(
            `select ${jobColumns(db())} from job where started_at is null order by id`,
          )
          .all()
          .map(jobOf),
      );
    },
    running() {
      return withContainers(
        db(),
        db()
          .query<Row<StoredRunningJob>, []>(
            `select ${jobColumns(db())}, cost from job where started_at is not null order by id`,
          )
          .all()
          .map(jobOf),
      );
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
    rowStop(run) {
      const id = rowIdOf(db(), run);
      return id === undefined ? undefined : { stop: stopIn(db(), id) };
    },
  };
}

export function jobsStore(db: Db): Jobs & JobRows {
  return {
    ...jobsReading(db),
    add({ task, line, priority, ...job }) {
      const { lastInsertRowid } = db()
        .query(
          `insert into job (pid, born, session, class, task, line, folder, content, priority,
             default_cost, given_cost, timeout, queued_at, queued_awake)
           values ($pid, $born, $session, $class, $task, $line, $folder, $content, $priority,
             $defaultCost, $weight, $timeout, $queuedAt, $queuedAwake)`,
        )
        .run({ ...job, task: task.text, line: line.text, priority: priority ? 1 : 0 });
      return Number(lastInsertRowid);
    },
    holdContainer(held) {
      const { container, wrapper, command, startedAt } = held;
      const id = rowIdOf(db(), wrapper);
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
      const id = rowIdOf(db(), run);
      if (id === undefined) return;
      db()
        .query("update job set command_pid = ?, command_born = ? where id = ?")
        .run(command.pid, command.born, id);
    },
    leave(run) {
      const id = rowIdOf(db(), run);
      if (id !== undefined) removeIn(db(), id);
    },
    remove(id) {
      removeIn(db(), id);
    },
    keepStop(run, news) {
      const id = rowIdOf(db(), run);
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
