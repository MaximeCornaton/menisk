import type { QueueStore, StoredJob, StoredRunningJob } from "../adapters/queue-store.ts";
import { estimate } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { type Lane, laneOf } from "../domain/queue.ts";

export interface QueueState {
  /** Each with the memory it is expected to need now, in GB. */
  waiting: (StoredJob & { cost: number; lane: Lane; servedAt: number | null })[];
  running: (StoredRunningJob & { lane: Lane })[];
}

export function queueState(store: QueueStore, capacity: Capacity): QueueState {
  return {
    waiting: store.waiting().map((job) => {
      const { cost } = estimate(store.runs(job.task), job.defaultCost, job.givenCost);
      const lane = laneOf(cost, capacity);
      return { ...job, cost, lane, servedAt: store.servedAt(lane, job.session) };
    }),
    running: store.running().map((job) => ({ ...job, lane: laneOf(job.cost, capacity) })),
  };
}
