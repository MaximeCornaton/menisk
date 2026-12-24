import { clock } from "../adapters/clock.ts";
import type { QueueReads, StoredJob } from "../adapters/queue-store.ts";
import type { Reading } from "../domain/awake.ts";
import type { Stop } from "../domain/end-of-place.ts";
import type { Capacity } from "../domain/machine.ts";
import { type QueueState, queueState, type StateReads } from "./queue-state.ts";

/** What one act takes of the queue: its jobs, the stops under way and the instant, all of one moment. */
export interface QueueLook {
  now: Reading;
  state: QueueState;
  stops: ReadonlyMap<number, Stop>;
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

/** The jobs whose place has not ended. */
export function without(state: QueueState, ended: ReadonlySet<number>): QueueState {
  const holds = ({ id }: StoredJob) => !ended.has(id);
  return { ...state, waiting: state.waiting.filter(holds), running: state.running.filter(holds) };
}
