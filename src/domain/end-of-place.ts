import { lasted, type Stamp } from "./awake.ts";
import { present } from "./present.ts";
import { MINUTE } from "./rule.ts";

/** Milliseconds given to a command that has to end. */
export interface Patience {
  /** From the request to stop until it is forced. */
  grace: number;
  /** What its place lasts when even that does not end it: a process stuck in macOS may stay. */
  lastWait: number;
}
export const PATIENCE: Patience = { grace: 10_000, lastWait: 30_000 };

/**
 * The signal to give the command before the stop, if any. A TERM is not given: the TERM of the stop is it, so
 * the command hears it once, and a program that force-quits on a second TERM is not forced.
 */
export function forwardedBefore(stop: NodeJS.Signals): NodeJS.Signals | undefined {
  return stop === "SIGTERM" ? undefined : stop;
}

/** What a place belongs to: the `menisk run`, the command it started, and what its container holds. */
export interface Alive {
  wrapper: boolean;
  command: boolean;
  /**
   * Undefined for a job without a container: the command is the only thing it holds. Else whether its
   * container has members, or cannot be read, which holds as much: it is asked again, and the limit ends it.
   */
  members?: boolean | undefined;
  /** Its members were asked to end and not yet forced: its place waits for the force. */
  ending?: boolean | undefined;
}

export interface TimedJob {
  /** Epoch milliseconds, null while it waits. */
  startedAt: number | null;
  /** The awake reading of its start: null while it waits, and for a job started with no awake clock to read. */
  startedAwake: number | null;
  /** Minutes of run time. */
  timeout: number;
}

/**
 * Its command has outlived its limit and the `menisk run` that kept it. One that lives is never
 * judged here: its own timer rules. A job with a
 * container is never stopped from here: only the process that watched it without a break may stop it
 * (its wrapper, its guard). When both are gone, see `isAbandoned`.
 */
export function isLeftBehind(job: TimedJob, alive: Alive, now: Stamp): boolean {
  return alive.members === undefined && !alive.wrapper && alive.command && isOver(job, now);
}

/**
 * Its container still holds members, nobody watches it, and its limit has passed by the last wait: it is
 * stopped from the sweep, the one that watched it without a break being gone. What stops it names the
 * session by its leader and its start, so a pid that is another process now is never touched.
 */
export function isAbandoned(job: TimedJob, alive: Alive, now: Stamp): boolean {
  return (
    alive.members === true &&
    !alive.wrapper &&
    !alive.command &&
    isOver(job, now, PATIENCE.lastWait)
  );
}

/** Something of the job lives: its `menisk run`, its command, or what its container holds (or could not be read). */
export function isAlive(alive: Alive): boolean {
  return alive.wrapper || alive.command || alive.members === true;
}

/**
 * A job that runs on and nobody watches, as a view says it: its command outlived its limit and its `menisk run`;
 * its container still holds members past its limit; or its container holds what could not be read, which is said
 * whatever the clock says (asked again at the next look). Three words that cannot overlap.
 */
export type Stranded = "left behind" | "abandoned" | "cannot be read";

/** Nothing of the job lives any more, or what is left of it has been waited for long enough. */
export function isFree(job: TimedJob, alive: Alive, now: Stamp): boolean {
  const holds = alive.command || alive.members === true;
  return !alive.wrapper && (!holds || (!alive.ending && isOver(job, now, PATIENCE.lastWait)));
}

/** By id, the places that have ended: what admission does not count, and what an act frees. */
export function placesEnded(
  jobs: readonly (TimedJob & { id: number })[],
  alive: ReadonlyMap<number, Alive>,
  now: Stamp,
): Set<number> {
  return new Set(
    jobs
      .filter((job) => isFree(job, present(alive.get(job.id), "facts of a job"), now))
      .map(({ id }) => id),
  );
}

/** The jobs whose place has not ended. */
export function stillPlaced<J extends { id: number }>(
  jobs: readonly J[],
  ended: ReadonlySet<number>,
): J[] {
  return jobs.filter((job) => !ended.has(job.id));
}

/** What is written of the stop of a job that nobody watches: when it was asked to end, and whether it was forced. */
export interface Stop {
  term: Stamp;
  forced: boolean;
}

/** The step of a stop that is due: TERM first, KILL once `grace` ms have passed since it, then nothing more. */
export function stepDue(
  stop: Stop | undefined,
  now: Stamp,
  grace: number,
): "term" | "kill" | undefined {
  if (!stop) return "term";
  return stop.forced || lasted(stop.term, now) < grace ? undefined : "kill";
}

/** Whether its limit, and `extra` more, has passed: its age is read on `lasted`, whichever clock its stamp has. */
function isOver({ startedAt, startedAwake, timeout }: TimedJob, now: Stamp, extra = 0): boolean {
  return (
    startedAt !== null &&
    lasted({ wall: startedAt, awake: startedAwake }, now) >= timeout * MINUTE + extra
  );
}
