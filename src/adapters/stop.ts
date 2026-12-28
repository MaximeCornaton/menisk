import { elapsedHere, type Stamp } from "../domain/awake.ts";
import type { StopStep, StopSteps } from "../domain/end-of-place.ts";
import type { MadeStep, StepOrder, StopState } from "../domain/stop-record.ts";
import { type Clock, clock } from "./clock.ts";
import type { NoAnswer } from "./no-answer.ts";

/** Milliseconds between two looks while a stop waits for what it asked to end. */
export const LOOK_EVERY = 100;
/**
 * Milliseconds a stop gives a KILL to be done: a killed process lives on for about 14 ms for each GB it holds (Apple
 * silicon, 24 Dec 2026). macOS stops listing it some tens of ms before all of that memory is back (about 30 ms for
 * 2 GB, 26 Dec 2026), so a place can be given back that much early. What a KILL cannot end (a process of another user,
 * one stuck in the system) is not waited for longer: the stop says that something is left.
 */
export const FORCE_LANDS_WITHIN = 1_000;

/** The signal of each step of a stop. */
export const SIGNAL_OF = {
  term: "SIGTERM",
  kill: "SIGKILL",
} as const satisfies Record<StopStep, NodeJS.Signals>;

/** What one look of a stop found. */
export interface Look<Held> {
  held: readonly Held[];
  /**
   * False when the processes could not be listed: `held` is then only what the stop could find without the list, so
   * nothing says that the rest has ended.
   */
  listed: boolean;
}

/**
 * What a stop needs to know of what it ends. One kind of job is one implementation: it says how the job is looked at
 * and signalled, and this file says when. Nothing else calls `ask` or `force`.
 */
export interface Steps<Held> {
  /** What the job holds now. */
  look(): Look<Held>;
  /** Asks what was looked at to end. */
  ask(held: readonly Held[]): void;
  /** Forces what was looked at to end. */
  force(held: readonly Held[]): void;
  /**
   * The stop as it stands after a look and before the signal made from it, with what that look found; written down
   * there by who waits on it (see `StopLog`).
   */
  keep<At extends Stamp>(stop: StopSteps<At>): StopState<At>;
  /** Whether what was looked at is still to wait for; by default, anything held. */
  left?(held: readonly Held[]): boolean;
}

/**
 * The one act of a stop: a look, the stop written down with what it found, then `send` gives the signal of the step
 * made from that very look, so nothing is signalled that was not just looked at. Nothing is signalled when the look
 * says that nothing is left, and only a listed look can say so.
 */
function rung<Held, At extends Stamp>(
  steps: Steps<Held>,
  step: StopStep | undefined,
  before: StopSteps<At> | undefined,
  at: { now(): At },
): { still: boolean; stop: StopState<At>; send: () => void } {
  const { held, listed } = steps.look();
  const still = !listed || (steps.left?.(held) ?? held.length > 0);
  const signal = still ? step : undefined;
  // Stamped after the look: the grace is what runs after the ask.
  const stop = steps.keep({
    asked: before?.asked ?? at.now(),
    killDue: before?.killDue ?? (step === "kill" ? at.now() : null),
  });
  const send = () => {
    if (signal === "term") steps.ask(held);
    if (signal === "kill") steps.force(held);
  };
  return { still, stop, send };
}

/**
 * The one stop that waits: asks all of it to end once, looks again every `LOOK_EVERY` ms until nothing is left or
 * `grace` ms of awake time are over (`elapsedHere`), then forces what each look finds, until one finds nothing or
 * `FORCE_LANDS_WITHIN` is over. It is the only code that waits for a job to end. A record that refuses a write holds
 * no signal back: a runaway must not run on because the queue is busy. Gives the stop as it stands when something was
 * still left then, undefined when nothing was.
 */
export async function climb<Held>(
  steps: Steps<Held>,
  grace: number,
  at: Clock = clock,
): Promise<StopState | undefined> {
  const first = rung(steps, "term", undefined, at);
  first.send();
  let { stop } = first;
  const { asked } = stop;
  while (elapsedHere(asked, at.now()) < grace) {
    if (!rung(steps, undefined, stop, at).still) return undefined;
    await Bun.sleep(LOOK_EVERY);
  }
  const forcing = at.now();
  for (;;) {
    const forced = rung(steps, "kill", stop, at);
    forced.send();
    if (!forced.still) return undefined;
    stop = forced.stop;
    if (elapsedHere(forcing, at.now()) >= FORCE_LANDS_WITHIN) return stop;
    await Bun.sleep(LOOK_EVERY);
  }
}

/**
 * One step of the same stop for who does not wait on it, a sweep: it looks, and gives what to write down and the send,
 * which the sweep calls once that is committed.
 */
export function stepOnce<Held>(steps: Steps<Held>, { step, before, at }: StepOrder): MadeStep {
  return rung(steps, step, before, at);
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

/**
 * What a stop says, once, when the processes cannot be listed: it could then only end part of the job. `stopped`
 * names that part.
 */
export function unlistedOnce(
  say: (text: string) => void,
  stopped: string,
): (error: NoAnswer) => void {
  let said = false;
  return (error) => {
    if (!said)
      say(
        `the processes of the job cannot be listed (${error.message}), so only ${stopped} was stopped`,
      );
    said = true;
  };
}
