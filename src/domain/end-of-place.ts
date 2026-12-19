import { MINUTE } from "./rule.ts";

/** Milliseconds given to a command that has to end. */
export interface Patience {
  /** From an INT or HUP given to the command until the stop goes on: it may answer by ending. */
  answer: number;
  /** From the request to stop until it is forced. */
  grace: number;
  /** What its place lasts when even that does not end it: a process stuck in macOS may stay. */
  lastWait: number;
}
/** What the stop of a command waits for: the moment to answer, then the grace before KILL. */
export type Ladder = Pick<Patience, "answer" | "grace">;
export const PATIENCE: Patience = { answer: 1_000, grace: 10_000, lastWait: 30_000 };

/**
 * A signal asked for that the command may answer by ending, as a shell does with the INT of its terminal. A
 * TERM is not one: it is the first step of the stop itself, which gives it once and waits no longer for it.
 */
export function mayAnswer(signal: NodeJS.Signals): boolean {
  return signal === "SIGINT" || signal === "SIGHUP";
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
  /** Minutes of run time. */
  timeout: number;
}

/**
 * Its command has outlived its limit and the `menisk run` that kept it. One that lives is never
 * judged here: its own timer rules, which does not count the sleep of the machine. A job with a
 * container is never stopped from here: only the process that watched it without a break may stop it
 * (its wrapper, its guard). When both are gone, see `isAbandoned`.
 */
export function isLeftBehind(job: TimedJob, alive: Alive, now: number): boolean {
  return alive.members === undefined && !alive.wrapper && alive.command && isOver(job, now);
}

/**
 * Its container still holds members, nobody watches it, and its limit has passed by the last wait: it is
 * stopped from the sweep, the one that watched it without a break being gone. What stops it names the
 * session by its leader and its start, so a pid that is another process now is never touched.
 */
export function isAbandoned(job: TimedJob, alive: Alive, now: number): boolean {
  return (
    alive.members === true &&
    !alive.wrapper &&
    !alive.command &&
    isOver(job, now - PATIENCE.lastWait)
  );
}

/** Nothing of the job lives any more, or what is left of it has been waited for long enough. */
export function isFree(job: TimedJob, alive: Alive, now: number): boolean {
  const holds = alive.command || alive.members === true;
  return !alive.wrapper && (!holds || (!alive.ending && isOver(job, now - PATIENCE.lastWait)));
}

function isOver({ startedAt, timeout }: TimedJob, now: number): boolean {
  return startedAt !== null && now >= startedAt + timeout * MINUTE;
}
