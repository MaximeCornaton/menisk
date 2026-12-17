import { MINUTE } from "./rule.ts";

/** Milliseconds given to a command that has to end. */
export interface Patience {
  /** From the request to stop until it is forced. */
  grace: number;
  /** What its place lasts when even that does not end it: a process stuck in macOS may stay. */
  lastWait: number;
}
export const PATIENCE: Patience = { grace: 10_000, lastWait: 30_000 };

/** The two processes a place belongs to: the `menisk run`, and the command it started. */
export interface Alive {
  wrapper: boolean;
  command: boolean;
}

export interface TimedJob {
  /** Epoch milliseconds, null while it waits. */
  startedAt: number | null;
  /** Minutes of run time. */
  timeout: number;
}

/**
 * Its command has outlived its limit and the `menisk run` that kept it. One that lives is never
 * judged here: its own timer rules, which does not count the sleep of the machine.
 */
export function isLeftBehind(job: TimedJob, alive: Alive, now: number): boolean {
  return !alive.wrapper && alive.command && isOver(job, now);
}

/** Nothing of the job lives any more, or what is left of it has been waited for long enough. */
export function isFree(job: TimedJob, alive: Alive, now: number): boolean {
  return !alive.wrapper && (!alive.command || isOver(job, now - PATIENCE.lastWait));
}

function isOver({ startedAt, timeout }: TimedJob, now: number): boolean {
  return startedAt !== null && now >= startedAt + timeout * MINUTE;
}
