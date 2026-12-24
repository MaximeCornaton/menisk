import type { QueueReads, StoredJob, StoredRunningJob } from "../adapters/queue-store.ts";
import type { Stamp } from "../domain/awake.ts";
import { type Asked, basisOf, estimate } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { type Lane, laneOf, type WaitingJob } from "../domain/queue.ts";
import { type Refusals, refusalId, refusedFor } from "../domain/refusal.ts";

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
  store: Pick<QueueReads, "past">,
  job: Pick<StoredJob, "task" | "class" | "defaultCost">,
  asked: Asked,
): number {
  const rule = { class: job.class, cost: job.defaultCost };
  return estimate(store.past(job.task), basisOf(rule, asked)).cost;
}

/**
 * What a waiting job weighs: the weight it entered with. Only a row of an older menisk has none and is weighed here,
 * which cannot know what was not kept: whether its rule spoke of its wrappers.
 */
function weightOf(store: StateReads, job: StoredJob): number {
  return job.weight ?? weigh(store, job, { given: null, ofWrapper: false });
}

/** When each lane last served each session, each read once, however many of its jobs wait. */
function servedOf(store: StateReads): (lane: Lane, session: number) => number | null {
  const read = new Map<string, number | null>();
  return (lane, session) => {
    const key = `${lane} ${session}`;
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
      const { session, task } = job;
      return {
        ...job,
        cost,
        lane,
        servedAt: servedAt(lane, session),
        refusedFor: refusedFor(refusals.get(refusalId({ lane, session, task })), now),
      };
    }),
    running: store.running().map((job) => ({ ...job, lane: laneOf(job.cost, capacity) })),
    refusals,
  };
}
