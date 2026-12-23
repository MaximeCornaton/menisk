import type { NewJob, QueueReads, StoredJob, StoredRunningJob } from "../adapters/queue-store.ts";
import { describesNothing } from "../domain/default-rules.ts";
import { estimate } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { type Lane, laneOf } from "../domain/queue.ts";

export interface QueueState {
  /** Each with the memory it is expected to need now, in GB. */
  waiting: (StoredJob & { cost: number; lane: Lane; servedAt: number | null })[];
  running: (StoredRunningJob & { lane: Lane })[];
}

/** The memory a job is expected to need now, and so its lane. */
export function expectedOf(store: QueueReads, job: StoredJob | NewJob, capacity: Capacity) {
  const { cost } = estimate(
    store.past(job.task),
    job.givenCost ?? job.defaultCost,
    job.givenCost === null && describesNothing(job),
  );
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
