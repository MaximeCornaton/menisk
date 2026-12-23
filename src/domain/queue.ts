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

/** Which job is the big one of an `alone` wait: the job that waits (`itself`), or one that runs or starts before it (`another`). */
export type Big = "itself" | "another";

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
  | { why: "alone"; big: Big }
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

/** The first job a lane does not start: it stops the lane for its own reason. */
export interface Head {
  kind: "head";
  reason: WaitReason;
}

/** A job after the head of its lane: it waits for the head, which it names by `head` and whose reason it carries as `ahead`. */
export interface Behind {
  kind: "behind";
  /** The id of the head of its lane. */
  head: number;
  ahead: WaitReason;
}

/** Where a waiting job that does not start stands in its lane. */
export type Standing = Head | Behind;

/** What one pass over the waiting jobs gives: who starts, and where each of the others stands, by job id. */
export interface Service<J extends Job> {
  starting: J[];
  /** Every waiting job that does not start: the first one its lane refuses is the head, the jobs after it are behind. */
  standings: Map<number, Standing>;
}

/**
 * The jobs that may start now: in each lane, the first ones of the order that fit together beside
 * what runs. Each starts itself when it asks, so the place of those before it is kept: a job starts
 * without waiting for them, and never in their place. The first that does not fit ends its lane, so
 * a large job is never overtaken for ever; the lanes do not wait for each other, but for one place
 * when the machine is out of memory: the priority job has it, then the oldest, so a stream of small
 * jobs never holds a large one. The only place where the rules are applied is `refusal`: a screen
 * and a line to an agent read its answer through `standings`, and weigh nothing again.
 */
export function serve<J extends WaitingJob>(
  waiting: readonly J[],
  running: readonly Job[],
  machine: Machine,
): Service<J> {
  const orders = LANES.flatMap((lane) => {
    const order = placesIn(waiting, lane).map(({ job }) => job);
    const [first] = order;
    return first ? [{ first, order }] : [];
  }).sort((a, b) => byPriorityThenAge(a.first, b.first));
  const taken: Job[] = [...running];
  const starting: J[] = [];
  const standings = new Map<number, Standing>();
  for (const { order } of orders) {
    for (const [index, job] of order.entries()) {
      const reason = refusal(job, taken, machine);
      if (reason) {
        standings.set(job.id, { kind: "head", reason });
        for (const after of order.slice(index + 1)) {
          standings.set(after.id, { kind: "behind", head: job.id, ahead: reason });
        }
        break;
      }
      taken.push(job);
      starting.push(job);
    }
  }
  // In the order of the lanes, whichever was weighed first.
  starting.sort((a, b) => LANES.indexOf(a.lane) - LANES.indexOf(b.lane));
  return { starting, standings };
}

/** A waiting job and its place in its lane, from 1. */
export interface Placed<J> {
  job: J;
  place: number;
}

/**
 * The waiting jobs of one lane in the order it serves them, each with its place. The one numbering of a lane
 * (a pure projection of `inOrder`): the wait line an agent reads and the live screen both take their places from
 * here, so the place a line names for a head is the place the screen shows.
 */
export function placesIn<J extends WaitingJob>(waiting: readonly J[], lane: Lane): Placed<J>[] {
  return inOrder(inLane(waiting, lane)).map((job, at) => ({ job, place: at + 1 }));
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
