import type { Capacity, Limits } from "./machine.ts";
import { present } from "./present.ts";
import { MINUTE } from "./units.ts";

/** The variable that names its job to whatever the job starts: the row, a bare number as 0.9.0 reads it. */
export const JOB_VARIABLE = "MENISK_JOB";
/** The variable that names, to whatever a job starts, the `menisk run` it runs under: it lives as long as the job. */
export const RUN_VARIABLE = "MENISK_RUN";
/** Milliseconds between two asks of a job that waits, at most. */
export const POLL = 2000;
/** Milliseconds a queued job pauses for each place up to its own, so that the head of a lane asks soonest. */
export const POLL_PER_PLACE = 250;

/** The pause of a job before it asks again: by its place in its lane where it is queued, `POLL` where it is not. */
export function pauseBeforeAsk(place?: number): number {
  return place === undefined ? POLL : Math.min(POLL_PER_PLACE * place, POLL);
}

/** A small job needs so little memory that it may start beside a large one. */
export const LANES = ["small", "large"] as const;
export type Lane = (typeof LANES)[number];

/**
 * How long, in milliseconds the machine is awake, the jobs behind a refused one may start before it. Then the lane
 * waits for it, so that a large job is not overtaken for ever.
 */
export const HEAD_PATIENCE = 10 * MINUTE;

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
  /** The date its lane counts its session from, in epoch milliseconds (`dateSessions`). */
  servedAt: number;
  /** Milliseconds since the refusal of this job's lane, session and task began (`refusal.ts`), null when none stands. */
  refusedFor: number | null;
}

/** What the system says of its own memory. */
export type Pressure = "normal" | "warning" | "critical";

export interface Machine {
  capacity: Capacity;
  pressure: Pressure;
}

/** The lane of a job is not declared, it follows from the memory it needs. */
export function laneOf(cost: number, { small }: Limits): Lane {
  return cost <= small.each ? "small" : "large";
}

/** What takes turns: a session, in one lane. */
export interface TurnKey {
  lane: Lane;
  session: number;
}

/** The date a lane counts a session from, as it is written. */
export interface Served extends TurnKey {
  /** Epoch milliseconds. */
  at: number;
}

/** What names the date of a session in a lane. */
export const turnId = ({ lane, session }: TurnKey): string => `${lane} ${session}`;

/** The least time between two dates, in milliseconds. */
const TICK = 1;

/**
 * The one home of the date a lane counts a session from: its last service, or else its first arrival there. It is
 * always before now. One that is not is of this very millisecond, or was written before the calendar was set back: it
 * comes back just before now, and pushes those it meets there, so that all keep their own order and one served now
 * comes after them. `lastServed` is what is written, asked once for each session. Gives the jobs with their dates, and
 * the dates that are not written yet: written while a job waits, a date outlives it, so a job cancelled and asked again
 * keeps the turn of its session.
 */
export function dateSessions<J extends TurnKey & { queuedAt: number }>(
  waiting: readonly J[],
  lastServed: (turn: TurnKey) => number | null,
  now: number,
): { waiting: (J & { servedAt: number })[]; due: Served[] } {
  const firstArrivals = new Map<string, Served>();
  for (const { lane, session, queuedAt } of waiting) {
    const key = turnId({ lane, session });
    const at = Math.min(firstArrivals.get(key)?.at ?? queuedAt, queuedAt);
    firstArrivals.set(key, { lane, session, at });
  }
  const sessions = [...firstArrivals.values()].map((arrival) => {
    const written = lastServed(arrival);
    return { ...arrival, at: written ?? arrival.at, written };
  });
  // From the latest: each is before the one after it, until one is so already, and then all the earlier ones are.
  let next = now;
  for (const one of sessions.toSorted((a, b) => a.at - b.at).reverse()) {
    if (one.at < next) break;
    next -= TICK;
    one.at = next;
  }
  const dates = new Map(sessions.map((one) => [turnId(one), one.at]));
  return {
    waiting: waiting.map((job) => ({
      ...job,
      servedAt: present(dates.get(turnId(job)), "date of a session that waits"),
    })),
    due: sessions
      .filter(({ at, written }) => at !== written)
      .map(({ lane, session, at }) => ({ lane, session, at })),
  };
}

/**
 * The order in which one lane serves its jobs: priority jobs, then sessions in turns. The first job
 * of every session comes before the second one of any, the session served longest ago first (`dateSessions`).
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
        a.job.servedAt - b.job.servedAt ||
        a.job.id - b.job.id,
    )
    .map(({ job }) => job);
}

function byPriorityThenAge(a: WaitingJob, b: WaitingJob): number {
  return Number(b.priority) - Number(a.priority) || a.id - b.id;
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

/** Why the pressure of the machine leaves a lane one job only, none when the lane takes what its capacity says. */
function holdOf(lane: Lane, pressure: Pressure): WaitReason | undefined {
  const reason = pressureReason(pressure);
  return reason === SHORT_OF_MEMORY && lane === "small" ? undefined : reason;
}

/** How many jobs a lane runs at once now. Out of memory, that one is of the whole queue (`refusal`). */
export function jobsAtOnce(lane: Lane, { capacity, pressure }: Machine): number {
  return holdOf(lane, pressure) ? 1 : capacity[lane].jobs;
}

/** A job its lane does not start for its own reason. */
export interface Refused {
  kind: "refused";
  reason: WaitReason;
  /** Milliseconds during which jobs behind may still start before it: the first job a lane refuses, while the lane is open. */
  passable?: number;
}

/** A job its lane is closed to: it waits for the job that closed it, named by `head`, whose reason it carries as `ahead`. */
export interface Behind {
  kind: "behind";
  /** The id of the job that closed the lane. */
  head: number;
  ahead: WaitReason;
}

/** Where a waiting job that does not start stands in its lane. */
export type Standing = Refused | Behind;

/** What one pass over the waiting jobs gives: who starts, and where each of the others stands, by job id. */
export interface Service<J extends Job> {
  starting: J[];
  /** Every waiting job that does not start. */
  standings: Map<number, Standing>;
  /** The first job each lane refuses: the patience for it runs from the first time it is one. */
  heads: J[];
}

/** Milliseconds during which a refused job may still be passed: a priority job never is. */
function passableFor({ priority, refusedFor }: WaitingJob): number {
  return priority ? 0 : Math.max(0, HEAD_PATIENCE - (refusedFor ?? 0));
}

/**
 * The jobs that may start now: in each lane, those of the order that fit together beside what runs and what starts
 * before them. Each starts itself when it asks, so the place of those before it is kept: a job starts without
 * waiting for them, and never in their place. A refused job is passed by those that fit for `HEAD_PATIENCE` from the
 * first time it is the head, then closes its lane until it starts; the lanes do not wait for each other, but for one place when the
 * machine is out of memory: the priority job has it, then the oldest, so a stream of small jobs never holds a
 * large one. The only place where the rules are applied is `refusal`: a screen and a line to an agent read its
 * answer through `standings`, and weigh nothing again.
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
  const heads: J[] = [];
  for (const { order } of orders) {
    let head: { job: J; reason: WaitReason } | undefined;
    let closed: Omit<Behind, "kind"> | undefined;
    for (const job of order) {
      if (closed) {
        standings.set(job.id, { kind: "behind", ...closed });
        continue;
      }
      const reason = refusal(job, taken, machine);
      if (!reason) {
        taken.push(job);
        starting.push(job);
        continue;
      }
      head ??= { job, reason };
      standings.set(job.id, { kind: "refused", reason });
      if (passableFor(job) === 0) closed = { head: job.id, ahead: reason };
    }
    if (!head) continue;
    const { job, reason } = head;
    heads.push(job);
    // A later refused job may have closed the lane: then nothing passes the first one either.
    if (!closed) standings.set(job.id, { kind: "refused", reason, passable: passableFor(job) });
  }
  // In the order of the lanes, whichever was weighed first.
  starting.sort((a, b) => LANES.indexOf(a.lane) - LANES.indexOf(b.lane));
  return { starting, standings, heads };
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
 * Why the capacity of a lane refuses a job beside `beside`, the jobs of that lane, whatever the pressure. Alone in
 * its lane a job always starts, so one that needs more than the lane holds would not wait for ever.
 */
function bookingRefusal(
  job: Job,
  beside: readonly Job[],
  { memory, jobs }: Capacity[Lane],
): WaitReason | undefined {
  if (beside.length === 0) return undefined;
  // One that needs more than the lane holds is not short of a figure: it is waiting for the lane to be empty (or for
  // the job that needs it to end).
  if (job.cost > memory) return { why: "alone", big: "itself" };
  if (beside.some((other) => other.cost > memory)) return { why: "alone", big: "another" };
  if (beside.length >= jobs) return { why: "at once", jobs };
  const together = beside.reduce((sum, other) => sum + other.cost, job.cost);
  return together > memory ? { why: "memory", gb: together - memory } : undefined;
}

/**
 * Whether a job may start beside `taken`, what runs and what starts before it: why not, or undefined. What the
 * machine would refuse when its pressure is normal is said first: the pressure is named only when it alone holds
 * the job.
 */
export function refusal(
  job: Job,
  taken: readonly Job[],
  { capacity, pressure }: Machine,
): WaitReason | undefined {
  const lane = inLane(taken, job.lane);
  const booked = bookingRefusal(job, lane, capacity[job.lane]);
  if (booked) return booked;
  // Out of memory, no lane has a place beside a job of the other.
  const beside = pressure === "critical" ? taken : lane;
  return beside.length === 0 ? undefined : holdOf(job.lane, pressure);
}
