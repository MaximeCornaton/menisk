import { readMachine } from "../adapters/machine.ts";
import { memoryOf, processes } from "../adapters/processes.ts";
import type { QueueStore, StoredJob } from "../adapters/queue-store.ts";
import { budgetOf, inLane, inOrder, LANES, type Lane, type Pressure } from "../domain/queue.ts";
import { freePlaces, stopLeftBehind } from "./end-places.ts";
import { queueState } from "./queue-state.ts";

export interface JobStatus {
  pid: number;
  session: number;
  class: string;
  line: string;
  folder: string;
  priority: boolean;
  /** Milliseconds spent in the queue. */
  waited: number;
  /** GB it is expected to need. */
  estimate: number;
}

export interface RunningJobStatus extends JobStatus {
  /** Milliseconds since it started. */
  ran: number;
  /** GB its whole process tree uses now. */
  used: number;
}

export interface LaneStatus {
  lane: Lane;
  running: RunningJobStatus[];
  waiting: JobStatus[];
}

export interface QueueStatus {
  /** GB the large jobs may use together. */
  budget: number;
  pressure: Pressure;
  lanes: LaneStatus[];
}

/** What runs and what waits, in the order it will be served. */
export async function queueStatus(store: QueueStore): Promise<QueueStatus> {
  await stopLeftBehind(store);
  const now = Date.now();
  const { waiting, running } = store.transaction(() => {
    freePlaces(store);
    return queueState(store);
  });
  const machine = readMachine();
  const all = processes();
  const lanes = LANES.map((lane) => ({
    lane,
    running: inLane(running, lane).map((job) => ({
      ...statusOf(job, job.startedAt, job.cost),
      ran: now - job.startedAt,
      used: job.command ? memoryOf(all, job.command.pid) : 0,
    })),
    waiting: inOrder(inLane(waiting, lane)).map((job) => statusOf(job, now, job.cost)),
  }));
  return { budget: budgetOf(machine), pressure: machine.pressure, lanes };
}

function statusOf(job: StoredJob, waitedUntil: number, cost: number): JobStatus {
  return {
    pid: job.pid,
    session: job.session,
    class: job.class,
    line: job.line,
    folder: job.folder,
    priority: job.priority,
    waited: waitedUntil - job.queuedAt,
    estimate: cost,
  };
}
