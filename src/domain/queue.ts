import type { Capacity } from "./machine.ts";

/** The variable that names its job to whatever the job starts. */
export const JOB_VARIABLE = "MENISK_JOB";

/** A small job needs so little memory that it may start beside a large one. */
export const LANES = ["small", "large"] as const;
export type Lane = (typeof LANES)[number];

export interface Job {
  /** Grows with the time of arrival. */
  id: number;
  /** Memory in GB. */
  cost: number;
  lane: Lane;
}

export interface WaitingJob extends Job {
  session: number;
  priority: boolean;
  /** Epoch milliseconds. */
  queuedAt: number;
  /** When this job's lane last started a job of the same session, null if it never did. */
  servedAt: number | null;
}

/** What the system says of its own memory. */
export type Pressure = "normal" | "warning" | "critical";

export interface Machine {
  capacity: Capacity;
  pressure: Pressure;
}

/** The lane of a job is not declared, it follows from the memory it needs. */
export function laneOf(cost: number, { small }: Capacity): Lane {
  return cost <= small.each ? "small" : "large";
}

/**
 * The order in which one lane serves its jobs: priority jobs, then sessions in turns. The first job
 * of every session comes before the second one of any, the session served longest ago first. One
 * never served counts as served when its job arrived: before it, new sessions would pass for ever.
 */
export function inOrder<J extends WaitingJob>(waiting: readonly J[]): J[] {
  const seen = new Map<number, number>();
  return [...waiting]
    .sort(byPriorityThenAge)
    .map((job) => {
      const turn = seen.get(job.session) ?? 0;
      seen.set(job.session, turn + 1);
      return { job, turn };
    })
    .sort(
      (a, b) =>
        Number(b.job.priority) - Number(a.job.priority) ||
        a.turn - b.turn ||
        lastServed(a.job) - lastServed(b.job) ||
        a.job.id - b.job.id,
    )
    .map(({ job }) => job);
}

function byPriorityThenAge(a: WaitingJob, b: WaitingJob): number {
  return Number(b.priority) - Number(a.priority) || a.id - b.id;
}

function lastServed(job: WaitingJob): number {
  return job.servedAt ?? job.queuedAt;
}

/**
 * The one job that may start now. Only the head of a lane may, so a large job is never overtaken
 * for ever by others that fit; the lanes do not wait for each other. When one place is left for
 * both, the priority job has it, then the oldest.
 *
 * Small jobs may use what large ones leave of their share, while no large job waits and the
 * system is at ease. Once one waits nothing more is lent, so it waits at most for the loans that
 * run: a stream of small jobs never holds it.
 */
export function admit<J extends WaitingJob>(
  waiting: readonly J[],
  running: readonly Job[],
  machine: Machine,
): J | undefined {
  if (machine.pressure === "critical" && running.length > 0) return undefined;
  const lending = machine.pressure === "normal" && inLane(waiting, "large").length === 0;
  return LANES.flatMap((lane) => inOrder(inLane(waiting, lane)).slice(0, 1))
    .sort(byPriorityThenAge)
    .find((head) => fits(head, running, machine, lending));
}

export function inLane<J extends Job>(jobs: readonly J[], lane: Lane): J[] {
  return jobs.filter((job) => job.lane === lane);
}

function weigh(jobs: readonly Job[]): number {
  return jobs.reduce((sum, job) => sum + job.cost, 0);
}

function fits(
  job: Job,
  running: readonly Job[],
  { capacity, pressure }: Machine,
  lending: boolean,
): boolean {
  const { memory, jobs } = capacity[job.lane];
  const beside = inLane(running, job.lane);
  // Both lanes together never pass the two shares, which is where a loan is paid back.
  const left = capacity.large.memory + capacity.small.memory - weigh(running);
  if (job.lane === "large") {
    // Alone in its lane, a job always runs: one that needs more than its share would otherwise never
    // run. It is counted at the share, so it waits for the loans to end and for nothing else.
    if (beside.length === 0) return left >= Math.min(job.cost, memory);
    if (pressure !== "normal") return false;
    return beside.length < jobs && weigh(beside) + job.cost <= memory && left >= job.cost;
  }
  if (beside.length === 0) return true;
  return (
    beside.length < jobs && (weigh(beside) + job.cost <= memory || (lending && left >= job.cost))
  );
}
