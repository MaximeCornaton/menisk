import { elapsedHere, type Reading } from "../domain/awake.ts";
import type { StopSteps } from "../domain/end-of-place.ts";
import { type Clock, clock } from "./clock.ts";
import type { NoAnswer } from "./no-answer.ts";

/** Milliseconds between two looks while a stop waits for what it asked to end. */
export const LOOK_EVERY = 100;
/**
 * Milliseconds a stop gives a KILL to be done, so that a place is given back after the memory it stood for: a killed
 * process lives on for about 14 ms for each GB it holds (Apple silicon, 24 Dec 2026). What a KILL cannot end (a
 * process of another user, one stuck in the system) is not waited for longer.
 */
export const FORCE_LANDS_WITHIN = 1_000;

/** What a stop needs to know of what it ends: the one place that lists it, and the one that signals it. */
export interface Steps<Held> {
  /** What the job holds now. */
  look(): readonly Held[];
  /** Asks what was looked at to end. */
  ask(held: readonly Held[]): void;
  /** Forces what was looked at to end. */
  force(held: readonly Held[]): void;
  /** Writes down the stop as it stands, after a look and before the signal made from it (see `StopLog`). */
  keep(stop: StopSteps): void;
  /** Whether what was looked at is still to wait for; by default, anything held. */
  left?(held: readonly Held[]): boolean;
}

/**
 * The one stop: asks all of it to end once, looks again every `LOOK_EVERY` ms until nothing is left or `grace` ms
 * of awake time are over (`elapsedHere`), then forces what each look finds, until one finds nothing or `FORCE_LANDS_WITHIN`
 * is over. It is the only code that waits for a job to end. Gives whether something was still left then.
 */
export async function climb<Held>(
  steps: Steps<Held>,
  grace: number,
  at: Clock = clock,
): Promise<boolean> {
  const left = steps.left ?? ((held: readonly Held[]) => held.length > 0);
  const first = steps.look();
  // The grace is what runs after the ask: the time of the first look is no part of it.
  const asked = at.now();
  let forced: Reading | null = null;
  const kept = (held: readonly Held[]) => {
    steps.keep({ asked, forced });
    return held;
  };
  const look = () => kept(steps.look());
  steps.ask(kept(first));
  while (elapsedHere(asked, at.now()) < grace && left(look())) await Bun.sleep(LOOK_EVERY);
  const forcing = at.now();
  for (let held = look(); left(held); held = look()) {
    forced = forcing;
    steps.keep({ asked, forced });
    steps.force(held);
    if (elapsedHere(forcing, at.now()) >= FORCE_LANDS_WITHIN) return true;
    await Bun.sleep(LOOK_EVERY);
  }
  return false;
}

/**
 * Gives a signal to a process, or to a group when `target` is negative; signal 0 only asks. Tells whether the
 * target exists: one that has ended is not an error, nor one that another user owns (a command behind sudo).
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
