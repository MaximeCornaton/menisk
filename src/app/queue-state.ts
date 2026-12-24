import type { JobFacts, QueueReads, StoredJob, StoredRunningJob } from "../adapters/queue-store.ts";
import { lasted, type Stamp } from "../domain/awake.ts";
import { estimate } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { type Lane, laneOf, type SessionTurn, type WaitingJob } from "../domain/queue.ts";

export interface QueueState {
  /** Each with the memory it is expected to need, in GB. */
  waiting: (StoredJob & WaitingJob)[];
  running: (StoredRunningJob & { lane: Lane })[];
}

/** What the state of the queue is read from. */
export type StateReads = Pick<QueueReads, "waiting" | "running" | "past" | "turn">;

/** What the runs of a job, its rule and what its caller said make it weigh: asked once, as it enters. */
export function weigh(
  store: Pick<QueueReads, "past">,
  { task, class: name, defaultCost }: Pick<JobFacts, "task" | "class" | "defaultCost">,
  said?: number,
): number {
  return estimate(store.past(task), { class: name, cost: defaultCost }, said).cost;
}

/**
 * What a waiting job weighs: the weight it entered with. A row an older menisk wrote has none, and is read by
 * the rule of that version.
 */
function weightOf(store: StateReads, job: StoredJob): number {
  return job.weight ?? weigh(store, job);
}

/** The turns of the sessions, each read once, however many of its jobs wait. */
function turnsOf(store: StateReads): (lane: Lane, session: number) => SessionTurn {
  const read = new Map<string, SessionTurn>();
  return (lane, session) => {
    const key = `${lane} ${session}`;
    const turn = read.get(key) ?? store.turn(lane, session);
    read.set(key, turn);
    return turn;
  };
}

/** The state of the queue at `now`. */
export function queueState(store: StateReads, capacity: Capacity, now: Stamp): QueueState {
  const turnOf = turnsOf(store);
  return {
    waiting: store.waiting().map((job) => {
      const cost = weightOf(store, job);
      const lane = laneOf(cost, capacity);
      const { servedAt, refusedSince } = turnOf(lane, job.session);
      const refusedFor = refusedSince && lasted(refusedSince, now);
      return { ...job, cost, lane, servedAt, refusedFor };
    }),
    running: store.running().map((job) => ({ ...job, lane: laneOf(job.cost, capacity) })),
  };
}
