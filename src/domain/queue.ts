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

/** Why a job is not started now: what `refusal` says, and nothing else. */
export type WaitReason =
  /** The machine is out of memory: a job starts only when no other runs. */
  | { why: "out of memory" }
  /** The machine is short of memory: a large job starts only when no other large job runs. */
  | { why: "short of memory" }
  /**
   * A job needs more memory than its lane holds, and a job of that size runs alone: `itself` when it is this
   * one, which waits for the lane to be empty, `another` when it is one that runs or starts before it, which it
   * waits to end.
   */
  | { why: "alone"; big: "itself" | "another" }
  /** As many jobs run in its lane as it takes at once. */
  | { why: "at once"; jobs: number }
  /** Its lane holds `gb` GB too little for it beside what runs and what starts before it. */
  | { why: "memory"; gb: number };

const OUT_OF_MEMORY: WaitReason = { why: "out of memory" };
const SHORT_OF_MEMORY: WaitReason = { why: "short of memory" };

/** What the pressure of the machine alone holds back, whatever the job: nothing when it is normal. */
export function pressureReason(pressure: Pressure): WaitReason | undefined {
  if (pressure === "critical") return OUT_OF_MEMORY;
  return pressure === "warning" ? SHORT_OF_MEMORY : undefined;
}

/** What one pass over the waiting jobs gives: who starts, and for each lane that is stopped, the first it stops and why. */
export interface Service<J extends Job> {
  starting: J[];
  /** The first job each lane does not start, with its refusal: the jobs after it wait for it. */
  blocked: Map<Lane, { job: J; reason: WaitReason }>;
}

/**
 * The jobs that may start now: in each lane, the first ones of the order that fit together beside
 * what runs. Each starts itself when it asks, so the place of those before it is kept: a job starts
 * without waiting for them, and never in their place. The first that does not fit ends its lane, so
 * a large job is never overtaken for ever; the lanes do not wait for each other, but for one place
 * when the machine is out of memory: the priority job has it, then the oldest, so a stream of small
 * jobs never holds a large one. The only place where the rules are applied is `refusal`: a screen
 * and a line to an agent read its answer through `blocked`, and weigh nothing again.
 */
export function serve<J extends WaitingJob>(
  waiting: readonly J[],
  running: readonly Job[],
  machine: Machine,
): Service<J> {
  const orders = LANES.flatMap((lane) => {
    const order = inOrder(inLane(waiting, lane));
    const [first] = order;
    return first ? [{ first, order }] : [];
  }).sort((a, b) => byPriorityThenAge(a.first, b.first));
  const taken: Job[] = [...running];
  const starting: J[] = [];
  const blocked = new Map<Lane, { job: J; reason: WaitReason }>();
  for (const { order } of orders) {
    for (const job of order) {
      const reason = refusal(job, taken, machine);
      if (reason) {
        blocked.set(job.lane, { job, reason });
        break;
      }
      taken.push(job);
      starting.push(job);
    }
  }
  // In the order of the lanes, whichever was weighed first.
  starting.sort((a, b) => LANES.indexOf(a.lane) - LANES.indexOf(b.lane));
  return { starting, blocked };
}

export function admit<J extends WaitingJob>(
  waiting: readonly J[],
  running: readonly Job[],
  machine: Machine,
): J[] {
  return serve(waiting, running, machine).starting;
}

export function inLane<J extends Job>(jobs: readonly J[], lane: Lane): J[] {
  return jobs.filter((job) => job.lane === lane);
}

/**
 * Whether a job may start beside `taken`, what runs and what starts before it: why not, or undefined. Alone in
 * its lane a job always starts, so one that needs more than the budget would not wait for ever.
 */
export function refusal(
  job: Job,
  taken: readonly Job[],
  { capacity, pressure }: Machine,
): WaitReason | undefined {
  if (pressure === "critical") return taken.length > 0 ? OUT_OF_MEMORY : undefined;
  const { memory, jobs } = capacity[job.lane];
  const beside = inLane(taken, job.lane);
  if (beside.length === 0) return undefined;
  if (job.lane === "large" && pressure !== "normal") return SHORT_OF_MEMORY;
  // Alone in its lane a job always fits, whatever it needs: so one that needs more than the lane holds is not
  // short of a figure, it is waiting for the lane to be empty (or for the job that needs it to end).
  if (job.cost > memory) return { why: "alone", big: "itself" };
  if (beside.some((other) => other.cost > memory)) return { why: "alone", big: "another" };
  if (beside.length >= jobs) return { why: "at once", jobs };
  const together = beside.reduce((sum, other) => sum + other.cost, job.cost);
  return together > memory ? { why: "memory", gb: together - memory } : undefined;
}
