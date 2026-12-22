import { elapsedHere } from "../domain/awake.ts";
import { type Clock, clock } from "./clock.ts";
import type { NoAnswer } from "./no-answer.ts";

/** Milliseconds between two looks while a stop waits for what it asked to end. */
export const LOOK_EVERY = 100;

/** What a stop needs to know of what it ends: the one place that lists it, and the one that signals it. */
export interface Steps<Held> {
  /** What the job holds now. */
  look(): readonly Held[];
  /** Asks what was looked at to end. */
  ask(held: readonly Held[]): void;
  /** Forces what was looked at to end. */
  force(held: readonly Held[]): void;
  /** Whether what was looked at is still to wait for; by default, anything held. */
  left?(held: readonly Held[]): boolean;
}

/**
 * The one stop: asks all of it to end once, looks again every `LOOK_EVERY` ms until nothing is left or `grace` ms
 * of awake time are over (`elapsedHere`), then forces what the last look finds. It is the only code that waits for a
 * job to end.
 */
export async function climb<Held>(
  steps: Steps<Held>,
  grace: number,
  at: Clock = clock,
): Promise<void> {
  const left = steps.left ?? ((held: readonly Held[]) => held.length > 0);
  steps.ask(steps.look());
  const start = at.now();
  while (elapsedHere(start, at.now()) < grace && left(steps.look())) await Bun.sleep(LOOK_EVERY);
  steps.force(steps.look());
}

/**
 * Gives a signal to a process, or to a group when `target` is negative; signal 0 only asks. Tells whether the
 * target exists: one that has ended is not an error, nor one that another user owns (a command behind sudo).
 * On Windows every signal ends the process at once (`TerminateProcess`): a TERM there has no grace, so a stop
 * only waits for what it has ended.
 */
export function signalTo(target: number, name: NodeJS.Signals | 0): boolean {
  try {
    process.kill(target, name);
    return true;
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    if (code === "EPERM") return true;
    if (code === "ESRCH") return false;
    throw error;
  }
}

/** Gives a signal to a process, or to the group of a negative number: the one way a stop reaches the system. */
export type Send = (pid: number, name: NodeJS.Signals) => void;

/** What a stop says when it could only end part of a job. */
export function cannotList(error: NoAnswer, stopped: string): string {
  return `the processes of the job cannot be listed (${error.message}), so only ${stopped} was stopped`;
}
