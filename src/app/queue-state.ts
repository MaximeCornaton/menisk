import type { QueueReads, StoredJob, StoredRunningJob } from "../adapters/queue-store.ts";
import { describesNothing } from "../domain/default-rules.ts";
import { estimate } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { type Lane, laneOf } from "../domain/queue.ts";

export interface QueueState {
  /** Each with the memory it is expected to need now, in GB. */
  waiting: (StoredJob & { cost: number; lane: Lane; servedAt: number | null })[];
  running: (StoredRunningJob & { lane: Lane })[];
}

/** The memory a job is expected to need now, and so its lane: the runs of its own task are what it learns from. */
export function expectedOf(
  store: QueueReads,
  job: Pick<StoredJob, "class" | "defaultCost" | "givenCost" | "task">,
  capacity: Capacity,
) {
  const { cost } = estimate(store.past(job.task), {
    fallback: job.defaultCost,
    given: job.givenCost,
    unknown: describesNothing(job),
    // A job does not keep which reading of its line chose its rule.
    ofWrapper: false,
  });
  return { cost, lane: laneOf(cost, capacity) };
}

export function queueState(store: QueueReads, capacity: Capacity): QueueState {
  return {
    waiting: store.waiting().map((job) => {
      const { cost, lane } = expectedOf(store, job, capacity);
      return { ...job, cost, lane, servedAt: store.servedAt(lane, job.session) };
    }),
    running: store.running().map((job) => ({ ...job, lane: laneOf(job.cost, capacity) })),
  };
}
