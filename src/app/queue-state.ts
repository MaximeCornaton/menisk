import type { QueueReads, StoredJob, StoredRunningJob } from "../adapters/queue-store.ts";
import { estimate } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { type Lane, laneOf } from "../domain/queue.ts";

export interface QueueState {
  /** Each with the memory it is expected to need, in GB. */
  waiting: (StoredJob & { cost: number; lane: Lane; servedAt: number | null })[];
  running: (StoredRunningJob & { lane: Lane })[];
}

/** What the state of the queue is read from. */
export type StateReads = Pick<QueueReads, "waiting" | "running" | "past" | "servedAt">;

/**
 * What a waiting job weighs: the weight it entered with. A row an older menisk wrote has none, and is read by
 * the rule of that version.
 */
function weightOf(
  store: StateReads,
  { weight, task, class: name, defaultCost }: StoredJob,
): number {
  return weight ?? estimate(store.past(task), { class: name, cost: defaultCost }).cost;
}

export function queueState(store: StateReads, capacity: Capacity): QueueState {
  return {
    waiting: store.waiting().map((job) => {
      const cost = weightOf(store, job);
      const lane = laneOf(cost, capacity);
      return { ...job, cost, lane, servedAt: store.servedAt(lane, job.session) };
    }),
    running: store.running().map((job) => ({ ...job, lane: laneOf(job.cost, capacity) })),
  };
}
