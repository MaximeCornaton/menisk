import { readMachine } from "../adapters/machine.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { memoryOf, memoryOfMembers, processes, rootOf } from "../adapters/processes.ts";
import type { QueueStore, StoredJob, StoredRunningJob } from "../adapters/queue-store.ts";
import type { Capacity } from "../domain/machine.ts";
import type { Process } from "../domain/processes.ts";
import { inLane, inOrder, LANES, type Lane, type Pressure } from "../domain/queue.ts";
import { freePlaces, settle } from "./end-places.ts";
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
  /** GB its whole process tree uses now; null when the system does not tell. */
  used: number | null;
}

export interface LaneStatus {
  lane: Lane;
  running: RunningJobStatus[];
  waiting: JobStatus[];
}

export interface QueueStatus {
  capacity: Capacity;
  pressure: Pressure;
  lanes: LaneStatus[];
}

/** What runs and what waits, in the order it will be served. */
export async function queueStatus(store: QueueStore): Promise<QueueStatus> {
  const held = await settle(store);
  const now = Date.now();
  const { capacity, pressure } = readMachine();
  const { waiting, running } = store.transaction(() => {
    freePlaces(store, held);
    return queueState(store, capacity);
  });
  const all = processes();
  const lanes = LANES.map((lane) => ({
    lane,
    running: inLane(running, lane).map((job) => ({
      ...statusOf(job, job.startedAt, job.cost),
      ran: now - job.startedAt,
      used: usedBy(job, all),
    })),
    waiting: inOrder(inLane(waiting, lane)).map((job) => statusOf(job, now, job.cost)),
  }));
  return { capacity, pressure, lanes };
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

/** What all of a job needs now: what its container holds, else the tree below its command. */
function usedBy(job: StoredRunningJob, all: Process[]): number | null {
  if (job.container) {
    try {
      return memoryOfMembers(job.container, job);
    } catch (error) {
      if (!(error instanceof NoAnswer)) throw error;
      return null;
    }
  }
  return job.command ? memoryOf(all, rootOf(job.command)) : 0;
}
