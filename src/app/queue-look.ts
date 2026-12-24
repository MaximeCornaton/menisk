import { clock } from "../adapters/clock.ts";
import type { QueueReads, StoredJob } from "../adapters/queue-store.ts";
import type { Reading } from "../domain/awake.ts";
import type { Capacity } from "../domain/machine.ts";
import type { StopState } from "../domain/stop-record.ts";
import { type QueueState, queueState, type StateReads } from "./queue-state.ts";

/** What one act takes of the queue: its jobs, the stops under way and the instant, all of one moment. */
export interface QueueLook {
  now: Reading;
  state: QueueState;
  stops: ReadonlyMap<number, StopState>;
}

export type LookReads = StateReads & Pick<QueueReads, "stops">;

/**
 * The one look at the queue, inside an act: what a poll, a sweep and a view judge from. The clock is read with the
 * queue, so that a job another process queues meanwhile is not after "now".
 */
export function lookAtQueue(store: LookReads, capacity: Capacity): QueueLook {
  const now = clock.now();
  return { now, state: queueState(store, capacity, now), stops: store.stops() };
}

/** Every job of the queue, whatever it does. */
export const jobsOf = ({ waiting, running }: Jobs): StoredJob[] => [...running, ...waiting];
type Jobs = { waiting: readonly StoredJob[]; running: readonly StoredJob[] };
