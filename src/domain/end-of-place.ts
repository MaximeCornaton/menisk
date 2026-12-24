import { lasted, type Stamp } from "./awake.ts";
import { MINUTE } from "./rule.ts";

/** Milliseconds given to a command that has to end. */
export interface Patience {
  /** From the request to stop until it is forced. */
  grace: number;
  /** What its place lasts after that, when even the force does not end it: a process stuck in macOS may stay. */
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
   * Whether something of the job is held beside its command: the members of its container, or what its stop found
   * that still lives. What cannot be read holds as much: it is asked again, and a limit ends it. Undefined for a job
   * with no container and no stop written down: the command is the only thing it holds.
   */
  members?: boolean | undefined;
  /** Its command runs in a container, so the command is its guard, which watches it too. */
  contained: boolean;
  /**
   * Undefined for a job that no stop was written down for. Else whether that stop is not over (see `isEnding`): its
   * place waits for what it holds to be gone.
   */
  ending?: boolean | undefined;
}

/** A stop, as its steps were written down: each may be made by another process. */
export interface StopSteps {
  /** When its members were asked to end. */
  asked: Stamp;
  /** When they were first forced, null until then. */
  forced: Stamp | null;
}

/** One step of that stop: TERM to all it holds, or KILL. */
export type StopStep = "term" | "kill";

/**
 * The step that is due: TERM once, then nothing for `grace` ms, then KILL to what each later look finds, as the stop
 * of a job that is watched does (`climb`).
 */
export function stepDue(
  stop: StopSteps | undefined,
  now: Stamp,
  grace: number,
): StopStep | undefined {
  if (!stop) return "term";
  return lasted(stop.asked, now) >= grace ? "kill" : undefined;
}

/**
 * A stop goes on until its force has had its last wait: a place is not given back while what it held still ends. What
 * cannot be read is never forced by a sweep, so its stop is then bounded from the ask: the grace, then that wait.
 */
export function isEnding({ asked, forced }: StopSteps, now: Stamp, unread: boolean): boolean {
  if (forced !== null) return lasted(forced, now) < PATIENCE.lastWait;
  return !unread || lasted(asked, now) < PATIENCE.grace + PATIENCE.lastWait;
}

export interface TimedJob {
  /** Epoch milliseconds, null while it waits. */
  startedAt: number | null;
  /** The awake reading of its start: null while it waits, and for a job started with no awake clock to read. */
  startedAwake: number | null;
  /** Minutes of run time. */
  timeout: number;
}

/** The guard of its container lives: it is the process that leads the container, so its command. */
export function hasGuard(alive: Alive): boolean {
  return alive.contained && alive.command;
}

/**
 * Who watches it: its `menisk run` while it lives, or in a container its guard while it lives and is not overdue. A
 * guard is overdue a grace and a last wait after the limit, or after a stop was asked, whichever comes first: one that
 * has not ended then (a stopped process) watches nothing, and no later ask, a sweep's own included, makes it watch
 * again.
 */
export function isWatched(
  job: TimedJob,
  alive: Alive,
  stop: StopSteps | undefined,
  now: Stamp,
): boolean {
  if (alive.wrapper) return true;
  if (!hasGuard(alive)) return false;
  const late = PATIENCE.grace + PATIENCE.lastWait;
  const askedLongAgo = stop !== undefined && lasted(stop.asked, now) >= late;
  return !askedLongAgo && !isOver(job, now, late);
}

/**
 * Its command has outlived its limit and the `menisk run` that kept it, with no container and no stop asked yet: a
 * command left behind at a terminal. One whose `menisk run` lives is never judged here: its own timer rules.
 */
export function isLeftBehind(job: TimedJob, alive: Alive, now: Stamp): boolean {
  return (
    !alive.contained &&
    alive.ending === undefined &&
    !alive.wrapper &&
    alive.command &&
    isOver(job, now)
  );
}

/**
 * Nobody watches it and something is left to end: it is stopped by the steps of the sweeps. A command left behind at
 * a terminal is from its limit. A stop already asked goes on at once; for what a container holds, one never asked
 * waits for the limit and the last wait. What stops it names each process by its pid and its start, so a pid that is
 * another process now is never touched.
 */
export function isAbandoned(
  job: TimedJob,
  alive: Alive,
  stop: StopSteps | undefined,
  now: Stamp,
): boolean {
  if (isWatched(job, alive, stop, now)) return false;
  if (isLeftBehind(job, alive, now)) return true;
  return (
    alive.members === true && (alive.ending !== undefined || isOver(job, now, PATIENCE.lastWait))
  );
}

/** Something of the job lives: its `menisk run`, its command, or what its container holds (or could not be read). */
export function isAlive(alive: Alive): boolean {
  return alive.wrapper || alive.command || alive.members === true;
}

/**
 * A job that runs on and nobody watches, as a view says it: its command outlived its limit and its `menisk run`;
 * it still holds processes that a stop or its limit ends; or it holds what could not be read, which is said
 * whatever the clock says (asked again at the next look). Three words that cannot overlap.
 */
export type Stranded = "left behind" | "abandoned" | "cannot be read";

/**
 * Nothing of the job lives any more, or what is left of it has been waited for long enough. A guard that lives holds
 * the place until a stop of its job is over.
 */
export function isFree(job: TimedJob, alive: Alive, now: Stamp): boolean {
  const holds = alive.command || alive.members === true;
  const isGuarded = hasGuard(alive) && alive.ending === undefined;
  return (
    !alive.wrapper &&
    (!holds || (!isGuarded && !alive.ending && isOver(job, now, PATIENCE.lastWait)))
  );
}

/** Whether its limit, and `extra` more, has passed: its age is read on `lasted`, whichever clock its stamp has. */
function isOver({ startedAt, startedAwake, timeout }: TimedJob, now: Stamp, extra = 0): boolean {
  return (
    startedAt !== null &&
    lasted({ wall: startedAt, awake: startedAwake }, now) >= timeout * MINUTE + extra
  );
}
