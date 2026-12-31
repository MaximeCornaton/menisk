import type { Stamp } from "../domain/awake.ts";
import { type Asked, basisOf, type Estimate, estimate, type Past } from "../domain/estimate.ts";
import type { Limits } from "../domain/machine.ts";
import { dateSessions, type Lane, laneOf, type Served, type WaitingJob } from "../domain/queue.ts";
import { type Refusals, refusalId, refusedFor } from "../domain/refusal.ts";
import type {
  JobsReading,
  QueueReading,
  StoredJob,
  StoredRunningJob,
} from "../domain/stored-queue.ts";
import { isWrapped } from "../domain/task.ts";

/** The jobs of the queue, the waiting ones ready for `serve`. */
export interface QueueJobs {
  /** Each with the memory it is expected to need, in GB. */
  waiting: (StoredJob & WaitingJob)[];
  running: (StoredRunningJob & { lane: Lane })[];
}

/** The jobs, with what a poll may write of them. */
export interface QueueState extends QueueJobs {
  /** The dates of the sessions that wait which are not written yet. */
  due: Served[];
  /** What is written down of the refusals, as read for `refusedFor`. */
  refusals: Refusals;
}

/** What the state of the queue is read from. */
export type StateReads = Pick<QueueReading, "turns" | "runs"> & {
  jobs: Pick<JobsReading, "waiting" | "running">;
};

/**
 * What a job weighs, from the runs of its own task and what is asked of it: its caller decides it once, as it enters
 * the queue, and every other reader takes the stored weight.
 */
export function weigh(
  past: Past,
  job: Pick<StoredJob, "class" | "defaultCost">,
  asked: Asked,
): Estimate {
  const rule = { class: job.class, cost: job.defaultCost };
  return estimate(past, basisOf(rule, asked));
}

/**
 * What an older menisk reads of the runs of a task: it took a wrapper for the command, so what this version keeps of the
 * command behind it, its runs and its kind, says nothing there.
 */
function pastOfOlder(store: StateReads, task: string): Past {
  const { own, alike } = store.runs.past(task);
  return { own, behind: [], alike: isWrapped(task) ? [] : alike };
}

/**
 * What a waiting job weighs: the weight it entered with. Only a row of an older menisk has none, and is weighed on what
 * that one reads, so that a job does not leave the lane it waits in.
 */
function weightOf(store: StateReads, job: StoredJob): number {
  if (job.weight !== null) return job.weight;
  return weigh(pastOfOlder(store, job.task), job, { given: null, ofWrapper: false }).cost;
}

/** The state of the queue at `now`. */
export function queueState(store: StateReads, limits: Limits, now: Stamp): QueueState {
  const refusals: Refusals = new Map(store.turns.refusals().map((one) => [refusalId(one), one]));
  const weighed = store.jobs.waiting().map((job) => {
    const cost = weightOf(store, job);
    const lane = laneOf(cost, limits);
    const { session, commandId } = job;
    const refusal = refusals.get(refusalId({ lane, session, commandId }));
    return { ...job, cost, lane, refusedFor: refusedFor(refusal, now) };
  });
  return {
    ...dateSessions(weighed, ({ lane, session }) => store.turns.servedAt(lane, session), now.wall),
    running: store.jobs.running().map((job) => ({ ...job, lane: laneOf(job.cost, limits) })),
    refusals,
  };
}
