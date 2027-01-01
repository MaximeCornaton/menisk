import { type Capacity, type Hardware, SHARE_BOOKED_WHEN_SHORT } from "./machine.ts";
import { present } from "./present.ts";
import { MINUTE, SECOND } from "./units.ts";

/** The variable that names its job to whatever the job starts: the row, a bare number as 0.9.0 reads it. */
export const JOB_VARIABLE = "MENISK_JOB";
/** The variable that names, to whatever a job starts, the `menisk run` it runs under: it lives as long as the job. */
export const RUN_VARIABLE = "MENISK_RUN";
/** Milliseconds between two asks of a job that waits, at most. */
export const POLL = 2000;
/** Milliseconds a queued job pauses for each place up to its own, so that the first of the queue asks soonest. */
export const POLL_PER_PLACE = 250;

/** The pause of a job before it asks again: by its place where it is queued, `POLL` where it is not. */
export function pauseBeforeAsk(place?: number): number {
  return place === undefined ? POLL : Math.min(POLL_PER_PLACE * place, POLL);
}

/**
 * How long, in milliseconds the machine is awake, the jobs behind a refused one may start before it whatever room
 * they leave it. Then it is owed that room, so that a large job is not overtaken for ever.
 */
export const HEAD_PATIENCE = 10 * MINUTE;

/**
 * How long, in milliseconds the machine is awake, a turn is kept for the job it was given to while nothing runs:
 * five asks of a job at the slowest (`POLL`). Then it is lost (`decide`).
 */
export const TURN_KEPT = 10 * SECOND;

export interface Job {
  /** Grows with the time of arrival. */
  id: number;
  /** Memory in GB. */
  cost: number;
}

export interface RunningJob extends Job {
  /** Milliseconds since it started (`lasted`). */
  ran: number;
}

export interface WaitingJob extends Job {
  session: number;
  priority: boolean;
  /** The date its session is counted from, in epoch milliseconds (`dateSessions`). */
  servedAt: number;
  /** Milliseconds since the refusal of this job's session and task began (`refusal.ts`), null when none stands. */
  refusedFor: number | null;
}

/** What the system says of its own memory. */
export type Pressure = "normal" | "warning" | "critical";

export interface Machine {
  hardware: Hardware;
  capacity: Capacity;
  pressure: Pressure;
}

/** The date a session is counted from, as it is written. */
export interface Served {
  session: number;
  /** Epoch milliseconds. */
  at: number;
}

/** The least time between two dates, in milliseconds. */
const TICK = 1;

/**
 * The one home of the date a session is counted from: its last service, or else its first arrival. It is always
 * before now. One that is not is of this very millisecond, or was written before the calendar was set back: it
 * comes back just before now, and pushes those it meets there, so that all keep their own order and one served now
 * comes after them. `lastServed` is what is written, asked once for each session. Gives the jobs with their dates, and
 * the dates that are not written yet: written while a job waits, a date outlives it, so a job cancelled and asked again
 * keeps the turn of its session.
 */
export function dateSessions<J extends { session: number; queuedAt: number }>(
  waiting: readonly J[],
  lastServed: (session: number) => number | null,
  now: number,
): { waiting: (J & { servedAt: number })[]; due: Served[] } {
  const firstArrivals = new Map<number, number>();
  for (const { session, queuedAt } of waiting) {
    firstArrivals.set(session, Math.min(firstArrivals.get(session) ?? queuedAt, queuedAt));
  }
  const sessions = [...firstArrivals].map(([session, arrival]) => {
    const written = lastServed(session);
    return { session, at: written ?? arrival, written };
  });
  // From the latest: each is before the one after it, until one is so already, and then all the earlier ones are.
  let next = now;
  for (const one of sessions.toSorted((a, b) => a.at - b.at).reverse()) {
    if (one.at < next) break;
    next -= TICK;
    one.at = next;
  }
  const dates = new Map(sessions.map((one) => [one.session, one.at]));
  return {
    waiting: waiting.map((job) => ({
      ...job,
      servedAt: present(dates.get(job.session), "date of a session that waits"),
    })),
    due: sessions
      .filter(({ at, written }) => at !== written)
      .map(({ session, at }) => ({ session, at })),
  };
}

/**
 * The order in which the queue serves its jobs: priority jobs, then sessions in turns. The first job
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

/** A waiting job and its place in the queue, from 1. */
interface Placed<J> {
  job: J;
  place: number;
}

/**
 * The waiting jobs in the order they are served, each with its place. The one numbering of the queue (a pure
 * projection of `inOrder`): the wait line an agent reads and the live screen both take their places from here, so the
 * place a line names is the place the screen shows.
 */
export function placesIn<J extends WaitingJob>(waiting: readonly J[]): Placed<J>[] {
  return inOrder(waiting).map((job, at) => ({ job, place: at + 1 }));
}

/**
 * Whether the start of a job is the turn of its session. It is not while one before it waits: that one was named
 * with it and has yet to start, and the turn is what keeps its place until it does.
 */
export function isTurnOfSession(job: WaitingJob, waiting: readonly WaitingJob[]): boolean {
  return !waiting.some(
    (other) => other.session === job.session && byPriorityThenAge(other, job) < 0,
  );
}

/** Which job is the big one of an `alone` wait: the job that waits (`itself`), or one that runs or starts before it (`another`). */
export type Big = "itself" | "another";

/** Why a job does not fit: what `refusal` says, and nothing else. */
export type WaitReason =
  /** The machine is out of memory: a job starts only when no other runs. */
  | { why: "out of memory" }
  /** The machine is short of memory: no more than `room` GB is booked at once. */
  | { why: "short of memory"; room: number }
  /**
   * A job needs more memory than the queue may book, and a job of that size runs alone: `itself` when it is this
   * one, which waits for the queue to be empty, `another` when it is one that runs or starts before it, which it
   * waits to end.
   */
  | { why: "alone"; big: Big }
  /** As many jobs run as the machine takes at once. */
  | { why: "at once"; jobs: number }
  /** The queue lacks `gb` GB for it beside what runs and what starts before it. */
  | { why: "memory"; gb: number };

/** GB that may be booked now: the one figure that the pressure of the machine changes. */
export function roomOf({ hardware, capacity, pressure }: Machine): number {
  if (pressure === "critical") return 0;
  return pressure === "warning"
    ? Math.min(capacity.memory, SHARE_BOOKED_WHEN_SHORT * hardware.memory)
    : capacity.memory;
}

/** What the pressure of the machine alone holds back: nothing when it is normal. */
export function pressureReason(machine: Machine): WaitReason | undefined {
  if (machine.pressure === "critical") return { why: "out of memory" };
  return machine.pressure === "warning"
    ? { why: "short of memory", room: roomOf(machine) }
    : undefined;
}

const booked = (jobs: readonly Job[]): number => jobs.reduce((sum, { cost }) => sum + cost, 0);

/** Why the capacity refuses a job beside `beside`, whatever the pressure. */
function bookingRefusal(
  job: Job,
  beside: readonly Job[],
  { memory, jobs }: Capacity,
): WaitReason | undefined {
  // One that needs more than may be booked is not short of a figure: it is waiting for the queue to be empty (or for
  // the job that needs it to end).
  if (job.cost > memory) return { why: "alone", big: "itself" };
  if (beside.some((other) => other.cost > memory)) return { why: "alone", big: "another" };
  if (beside.length >= jobs) return { why: "at once", jobs };
  const together = booked(beside) + job.cost;
  return together > memory ? { why: "memory", gb: together - memory } : undefined;
}

/**
 * Whether a job may start beside `beside`, what runs and what starts before it: why not, or undefined. Beside nothing
 * a job always starts, so one that needs more than the room would not wait for ever. What the machine would refuse when
 * its pressure is normal is said first: the pressure is named only when it alone holds the job.
 */
export function refusal(
  job: Job,
  beside: readonly Job[],
  machine: Machine,
): WaitReason | undefined {
  if (beside.length === 0) return undefined;
  const full = bookingRefusal(job, beside, machine.capacity);
  if (full) return full;
  return booked(beside) + job.cost > roomOf(machine) ? pressureReason(machine) : undefined;
}

/** A job that does not fit now. */
export interface Refused {
  kind: "refused";
  reason: WaitReason;
  /**
   * On the first job that does not start, and on it alone: the milliseconds during which jobs behind may still start
   * before it whatever room they leave it, 0 once it is owed that room.
   */
  passable?: number;
}

/**
 * A job that fits now and would take the room that a job ahead of it is owed: `owed` is the id of the refused job it
 * waits behind, whose reason it carries as `ahead`.
 */
export interface Behind {
  kind: "behind";
  owed: number;
  ahead: WaitReason;
}

/** Where a waiting job that does not start stands. */
export type Standing = Refused | Behind;

/** What one pass over the waiting jobs gives: who starts, and where each of the others stands, by job id. */
interface Service<J extends Job> {
  starting: J[];
  /** Every waiting job that does not start. */
  standings: Map<number, Standing>;
  /** The first job that is refused: the patience for it runs from the first time it is the one. */
  head: J | undefined;
}

/** Milliseconds during which a refused job may still be passed: a priority job never is. */
const patienceOf = ({ priority }: WaitingJob): number => (priority ? 0 : HEAD_PATIENCE);

/** A refused job that has waited long enough to keep its room. */
interface Owed {
  job: Job;
  /** Milliseconds since it is owed. */
  since: number;
  /** What is told to a job that would take its room. */
  behind: Behind;
}

/**
 * The one rule of fairness: whether a job may start and leave an owed one its room, which is whether the owed job would
 * still fit beside all that started since it is owed, plus this job. What started before is left out: it is what the
 * owed job waits for the end of, so it starts at the latest when all of that has ended.
 */
function leavesRoom(
  { job: owed, since }: Owed,
  job: Job,
  taken: readonly RunningJob[],
  machine: Machine,
): boolean {
  const startedSince = taken.filter((other) => other.ran <= since);
  return refusal(owed, [...startedSince, job], machine) === undefined;
}

/**
 * The jobs that may start now: those of the order that fit beside what runs and what starts before them, and leave
 * every owed job ahead of them its room. Each starts itself when it asks, so the place of those before it is kept: a
 * job starts without waiting for them, and never in their place, but for a turn that nobody takes (`decide`). Beside
 * nothing the first of the order always starts. The only place where the rules are applied is `refusal`: a screen and
 * a line to an agent read its answer through `standings`, and weigh nothing again.
 */
export function serve<J extends WaitingJob>(
  waiting: readonly J[],
  running: readonly RunningJob[],
  machine: Machine,
): Service<J> {
  const taken: RunningJob[] = [...running];
  const starting: J[] = [];
  const standings = new Map<number, Standing>();
  const owed: Owed[] = [];
  let head: J | undefined;
  for (const job of inOrder(waiting)) {
    const reason = refusal(job, taken, machine);
    const wronged = reason ? undefined : owed.find((one) => !leavesRoom(one, job, taken, machine));
    if (!reason && !wronged) {
      taken.push({ id: job.id, cost: job.cost, ran: 0 });
      starting.push(job);
      continue;
    }
    const behind: Behind = wronged?.behind ?? {
      kind: "behind",
      owed: job.id,
      ahead: present(reason, "reason of a job that does not start"),
    };
    const patienceLeft = patienceOf(job) - (job.refusedFor ?? 0);
    standings.set(
      job.id,
      reason
        ? { kind: "refused", reason, ...(head ? {} : { passable: Math.max(0, patienceLeft) }) }
        : behind,
    );
    head ??= job;
    if (patienceLeft <= 0) owed.push({ job, since: -patienceLeft, behind });
  }
  return { starting, standings, head };
}
