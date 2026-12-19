import { readHardware, readMachine } from "../adapters/machine.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { memoryOf, memoryOfMembers, processes } from "../adapters/processes.ts";
import type { QueueStore, StoredJob, StoredRunningJob } from "../adapters/queue-store.ts";
import { elapsed } from "../domain/history.ts";
import type { Capacity, Hardware } from "../domain/machine.ts";
import type { Process } from "../domain/processes.ts";
import { inLane, inOrder, LANES, type Lane, type Machine, type Pressure } from "../domain/queue.ts";
import { type WaitReason, waitReasons } from "../domain/wait-reason.ts";
import { endedPlaces, freePlaces, settle } from "./end-places.ts";
import { type QueueState, queueState } from "./queue-state.ts";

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

/** What `status` shows, and for the jobs that wait the reason of the first one `admit` leaves in each lane, by pid. */
export interface QueueView {
  /** What the machine is made of. */
  hardware: Hardware;
  status: QueueStatus;
  reasons: ReadonlyMap<number, WaitReason>;
}

/** What runs and what waits, in the order it will be served. */
export async function queueStatus(store: QueueStore): Promise<QueueStatus> {
  return (await settledView(store)).status;
}

/** After a sweep: the places that ended are freed and what a `menisk run` left behind is stopped, as `menisk run` does. */
export async function settledView(store: QueueStore): Promise<QueueView> {
  const held = await settle(store);
  const hardware = readHardware();
  const machine = readMachine(hardware);
  const state = store.transaction(() => {
    freePlaces(store, held);
    // The clock is read with the queue: a job another process queues meanwhile is not after "now".
    return { ...queueState(store, machine.capacity), now: Date.now() };
  });
  return viewOf(state, machine, hardware);
}

/**
 * The same facts for a screen that refreshes all the time: it decides nothing and writes nothing. It stops
 * and frees no place, and leaves out the jobs whose processes have ended, which the next sweep frees. A
 * container that nobody watches still shows as it is until that sweep.
 */
export function seenView(store: QueueStore): QueueView {
  const hardware = readHardware();
  const machine = readMachine(hardware);
  const state = store.transaction(() => {
    const ended = endedPlaces(store);
    const all = queueState(store, machine.capacity);
    return {
      now: Date.now(),
      waiting: all.waiting.filter((job) => !ended.has(job.id)),
      running: all.running.filter((job) => !ended.has(job.id)),
    };
  });
  return viewOf(state, machine, hardware);
}

function viewOf(
  state: QueueState & { now: number },
  { capacity, pressure }: Machine,
  hardware: Hardware,
): QueueView {
  const { waiting, running, now } = state;
  const all = processes();
  const lanes = LANES.map((lane) => ({
    lane,
    running: inLane(running, lane).map((job) => ({
      ...statusOf(job, job.startedAt, job.cost),
      ran: elapsed(job.startedAt, now),
      used: usedBy(job, all),
    })),
    waiting: inOrder(inLane(waiting, lane)).map((job) => statusOf(job, now, job.cost)),
  }));
  const reasons = waitReasons(waiting, running, { capacity, pressure });
  const byPid = new Map<number, WaitReason>();
  for (const job of waiting) {
    const reason = reasons.get(job.id);
    if (reason) byPid.set(job.pid, reason);
  }
  return { hardware, status: { capacity, pressure, lanes }, reasons: byPid };
}

function statusOf(job: StoredJob, waitedUntil: number, cost: number): JobStatus {
  return {
    pid: job.pid,
    session: job.session,
    class: job.class,
    line: job.line,
    folder: job.folder,
    priority: job.priority,
    waited: elapsed(job.queuedAt, waitedUntil),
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
  return job.command ? memoryOf(all, job.command.pid) : 0;
}

/** How the memory that jobs may take is shared, for the bar of the screen. */
export interface MemoryShares {
  /** One for each large job that runs; `measured` is false when only what it was expected to need is known. */
  jobs: { label: string; gb: number; measured: boolean }[];
  /** What the large jobs may still take. */
  free: number;
  small: { used: number; limit: number; measured: boolean };
}

export function memoryShares({ capacity, lanes }: QueueStatus): MemoryShares {
  const share = (job: RunningJobStatus) => ({
    gb: typeof job.used === "number" ? job.used : job.estimate,
    measured: typeof job.used === "number",
  });
  const large = lanes.find((one) => one.lane === "large")?.running ?? [];
  const small = (lanes.find((one) => one.lane === "small")?.running ?? []).map(share);
  const jobs = large.map((job) => ({ label: job.class, ...share(job) }));
  return {
    jobs,
    free: Math.max(0, capacity.large.memory - jobs.reduce((sum, job) => sum + job.gb, 0)),
    small: {
      used: small.reduce((sum, job) => sum + job.gb, 0),
      limit: capacity.small.memory,
      measured: small.every((job) => job.measured),
    },
  };
}
