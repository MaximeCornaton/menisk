import type { QueueReads, StoredJob, StoredRunningJob } from "../adapters/queue-store.ts";
import type { Stamp } from "../domain/awake.ts";
import { type Asked, basisOf, estimate, type Past } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { type Lane, laneOf, turnKey, type WaitingJob } from "../domain/queue.ts";
import { type Refusals, refusalId, refusedFor } from "../domain/refusal.ts";
import { isWrapped } from "../domain/task.ts";

/** The jobs of the queue, the waiting ones ready for `serve`. */
export interface QueueJobs {
  /** Each with the memory it is expected to need, in GB. */
  waiting: (StoredJob & WaitingJob)[];
  running: (StoredRunningJob & { lane: Lane })[];
}

/** The jobs, with what a poll may write of them. */
export interface QueueState extends QueueJobs {
  /** What is written down of the refusals, as read for `refusedFor`. */
  refusals: Refusals;
}

/** What the state of the queue is read from. */
export type StateReads = Pick<QueueReads, "waiting" | "running" | "past" | "servedAt" | "refusals">;

/**
 * What a job weighs, from the runs of its own task and what is asked of it: its caller decides it once, as it enters
 * the queue, and every other reader takes the stored weight.
 */
export function weigh(
  past: Past,
  job: Pick<StoredJob, "class" | "defaultCost">,
  asked: Asked,
): number {
  const rule = { class: job.class, cost: job.defaultCost };
  return estimate(past, basisOf(rule, asked)).cost;
}

/**
 * What an older menisk reads of the runs of a task: it took a wrapper for the command, so what this version keeps of the
 * command behind it, its runs and its kind, says nothing there.
 */
function pastOfOlder(store: StateReads, task: string): Past {
  const { own, alike } = store.past(task);
  return { own, behind: [], alike: isWrapped(task) ? [] : alike };
}

/**
 * What a waiting job weighs: the weight it entered with. Only a row of an older menisk has none, and is weighed on what
 * that one reads, so that a job does not leave the lane it waits in.
 */
function weightOf(store: StateReads, job: StoredJob): number {
  if (job.weight !== null) return job.weight;
  return weigh(pastOfOlder(store, job.task), job, { given: null, ofWrapper: false });
}

/** When each lane last served each session, each read once, however many of its jobs wait. */
function servedOf(store: StateReads): (lane: Lane, session: number) => number | null {
  const read = new Map<string, number | null>();
  return (lane, session) => {
    const key = turnKey(lane, session);
    const at = read.has(key) ? (read.get(key) ?? null) : store.servedAt(lane, session);
    read.set(key, at);
    return at;
  };
}

/** The state of the queue at `now`. */
export function queueState(store: StateReads, capacity: Capacity, now: Stamp): QueueState {
  const servedAt = servedOf(store);
  const refusals: Refusals = new Map(store.refusals().map((one) => [refusalId(one), one]));
  return {
    waiting: store.waiting().map((job) => {
      const cost = weightOf(store, job);
      const lane = laneOf(cost, capacity);
      const { session, commandId } = job;
      return {
        ...job,
        cost,
        lane,
        servedAt: servedAt(lane, session),
        refusedFor: refusedFor(refusals.get(refusalId({ lane, session, commandId })), now),
      };
    }),
    running: store.running().map((job) => ({ ...job, lane: laneOf(job.cost, capacity) })),
    refusals,
  };
}
