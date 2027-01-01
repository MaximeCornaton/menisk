import { lasted, type Stamp } from "../domain/awake.ts";
import { type Asked, basisOf, type Estimate, estimate, type Past } from "../domain/estimate.ts";
import { dateSessions, type RunningJob, type Served, type WaitingJob } from "../domain/queue.ts";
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
  /** Each with the time since it started. */
  running: (StoredRunningJob & RunningJob)[];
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
 * that one reads, so that both book the same for it.
 */
function weightOf(store: StateReads, job: StoredJob): number {
  if (job.weight !== null) return job.weight;
  return weigh(pastOfOlder(store, job.task), job, { given: null, ofWrapper: false }).cost;
}

/** The state of the queue at `now`. */
export function queueState(store: StateReads, now: Stamp): QueueState {
  const refusals: Refusals = new Map(store.turns.refusals().map((one) => [refusalId(one), one]));
  const weighed = store.jobs.waiting().map((job) => ({
    ...job,
    cost: weightOf(store, job),
    refusedFor: refusedFor(refusals.get(refusalId(job)), now),
  }));
  return {
    ...dateSessions(weighed, (session) => store.turns.servedAt(session), now.wall),
    running: store.jobs.running().map((job) => ({
      ...job,
      ran: lasted({ wall: job.startedAt, awake: job.startedAwake }, now),
    })),
    refusals,
  };
}
