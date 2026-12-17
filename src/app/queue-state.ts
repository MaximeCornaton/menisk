import type { QueueStore, StoredJob, StoredRunningJob } from "../adapters/queue-store.ts";
import { estimate } from "../domain/estimate.ts";
import { laneOf } from "../domain/queue.ts";

export interface QueueState {
  /** Each with the memory it is expected to need now, in GB. */
  waiting: (StoredJob & { cost: number; servedAt: number | null })[];
  running: StoredRunningJob[];
}

export function queueState(store: QueueStore): QueueState {
  return {
    waiting: store.waiting().map((job) => {
      const { cost } = estimate(store.runs(job.task), job.defaultCost, job.givenCost);
      return { ...job, cost, servedAt: store.servedAt(laneOf(cost), job.session) };
    }),
    running: store.running(),
  };
}
