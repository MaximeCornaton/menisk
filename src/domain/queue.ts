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
  /** When this job's lane last served its session, null if it never did. */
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
 * Whether the start of a job is the turn of its session in its lane. It is not while one before it waits:
 * that one was named with it and has yet to start, and the turn is what keeps its place until it does.
 */
export function isTurnOfSession(job: WaitingJob, waiting: readonly WaitingJob[]): boolean {
  return !inLane(waiting, job.lane).some(
    (other) => other.session === job.session && byPriorityThenAge(other, job) < 0,
  );
}

/**
 * The jobs that may start now: in each lane, the first ones of the order that fit together beside
 * what runs. Each starts itself when it asks, so the place of those before it is kept: a job starts
 * without waiting for them, and never in their place. The first that does not fit ends its lane, so
 * a large job is never overtaken for ever; the lanes do not wait for each other. When one place is
 * left for both, the priority job has it, then the oldest: a stream of small jobs never holds a
 * large one.
 */
export function admit<J extends WaitingJob>(
  waiting: readonly J[],
  running: readonly Job[],
  machine: Machine,
): J[] {
  const orders = LANES.map((lane) => inOrder(inLane(waiting, lane)));
  if (machine.pressure === "critical") {
    if (running.length > 0) return [];
    return orders
      .flatMap((order) => order.slice(0, 1))
      .sort(byPriorityThenAge)
      .slice(0, 1);
  }
  return orders.flatMap((order) => {
    const blocked = order.findIndex(
      (job, place) => !fits(job, [...running, ...order.slice(0, place)], machine),
    );
    return blocked === -1 ? order : order.slice(0, blocked);
  });
}

export function inLane<J extends Job>(jobs: readonly J[], lane: Lane): J[] {
  return jobs.filter((job) => job.lane === lane);
}

function fits(job: Job, running: readonly Job[], { capacity, pressure }: Machine): boolean {
  const { memory, jobs } = capacity[job.lane];
  const beside = inLane(running, job.lane);
  // Alone, a job always fits: one that needs more than the budget would otherwise never run.
  if (beside.length === 0) return true;
  if (job.lane === "large" && pressure !== "normal") return false;
  const together = beside.reduce((sum, other) => sum + other.cost, job.cost);
  return beside.length < jobs && together <= memory;
}
