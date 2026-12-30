import { clock } from "../adapters/clock.ts";
import type { Reading } from "../domain/awake.ts";
import type { Limits } from "../domain/machine.ts";
import type { Choice } from "../domain/mode.ts";
import type { StopState } from "../domain/stop-record.ts";
import type { JobsReading, QueueReading, StoredJob } from "../domain/stored-queue.ts";
import { type QueueState, queueState, type StateReads } from "./queue-state.ts";

/** What one act takes of the queue: its jobs, the stops under way, the mode chosen and the instant, all of one moment. */
export interface QueueLook {
  now: Reading;
  state: QueueState;
  stops: ReadonlyMap<number, StopState>;
  /** What the machine of this look is made with: never read before or beside it. */
  choice: Choice | undefined;
}

export type LookReads = StateReads & { jobs: Pick<JobsReading, "stops"> } & Pick<
    QueueReading,
    "mode"
  >;

/**
 * The one look at the queue, inside an act: what a poll, a sweep and a view judge from. The clock is read with the
 * queue, so that a job another process queues meanwhile is not after "now".
 */
export function lookAtQueue(store: LookReads, limits: Limits): QueueLook {
  const now = clock.now();
  const state = queueState(store, limits, now);
  return { now, state, stops: store.jobs.stops(), choice: store.mode.chosenMode() };
}

/** Every job of the queue, whatever it does. */
export const jobsOf = ({ waiting, running }: Jobs): StoredJob[] => [...running, ...waiting];
type Jobs = { waiting: readonly StoredJob[]; running: readonly StoredJob[] };
