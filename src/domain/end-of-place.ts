import { hasLasted } from "./awake.ts";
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
  /** The awake reading of its start: null while it waits, and for a job that an older menisk started. */
  startedAwake: number | null;
  /** Minutes of run time. */
  timeout: number;
}

/**
 * Its command has outlived its limit and the `menisk run` that kept it. One that lives is never
 * judged here: its own timer rules; every time here is awake time, which leaves out the sleep of the machine. A job with a
 * container is never stopped from here: only the process that watched it without a break may stop it
 * (its wrapper, its guard). When both are gone, see `isAbandoned`.
 */
export function isLeftBehind(job: TimedJob, alive: Alive, awake: number): boolean {
  return alive.members === undefined && !alive.wrapper && alive.command && isOver(job, awake);
}

/**
 * Its container still holds members, nobody watches it, and its limit has passed by the last wait: it is
 * stopped from the sweep, the one that watched it without a break being gone. What stops it names the
 * session by its leader and its start, so a pid that is another process now is never touched.
 */
export function isAbandoned(job: TimedJob, alive: Alive, awake: number): boolean {
  return (
    alive.members === true &&
    !alive.wrapper &&
    !alive.command &&
    isOver(job, awake - PATIENCE.lastWait)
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
export function isFree(job: TimedJob, alive: Alive, awake: number): boolean {
  const holds = alive.command || alive.members === true;
  return !alive.wrapper && (!holds || (!alive.ending && isOver(job, awake - PATIENCE.lastWait)));
}

/** `awake` is a reading of the awake clock. A job started without an awake stamp is over: see `hasLasted`. */
function isOver({ startedAt, startedAwake, timeout }: TimedJob, awake: number): boolean {
  return startedAt !== null && hasLasted(startedAwake, awake, timeout * MINUTE);
}
