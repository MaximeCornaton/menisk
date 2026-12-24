import { elapsedHere, type Reading } from "../domain/awake.ts";
import type { StopStep } from "../domain/end-of-place.ts";
import type { Steps } from "../domain/steps.ts";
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

/** The signal of each step of a stop. */
export const SIGNAL_OF = {
  term: "SIGTERM",
  kill: "SIGKILL",
} as const satisfies Record<StopStep, NodeJS.Signals>;

/** The steps of a stop as the ladder stamps them, on the clock it waits with. */
interface Stamped {
  asked: Reading;
  forced: Reading | null;
}

/**
 * The one act of a stop: a look, the stop written down with what it found, then the signal of the step made from that
 * very look, so nothing is signalled that was not just looked at. Nothing is signalled when the look says that
 * nothing is left, and only a listed look can say so.
 */
function rung<Held>(
  steps: Steps<Held>,
  step: StopStep | undefined,
  before: Stamped | undefined,
  at: Clock,
): { still: boolean; stop: Stamped } {
  const { held, listed } = steps.look();
  const still = !listed || (steps.left?.(held) ?? held.length > 0);
  const signal = still ? step : undefined;
  // Stamped after the look: the grace is what runs after the ask.
  const stop = {
    asked: before?.asked ?? at.now(),
    forced: before?.forced ?? (signal === "kill" ? at.now() : null),
  };
  steps.keep(stop);
  if (signal === "term") steps.ask(held);
  if (signal === "kill") steps.force(held);
  return { still, stop };
}

/**
 * The one stop that waits: asks all of it to end once, looks again every `LOOK_EVERY` ms until nothing is left or
 * `grace` ms of awake time are over (`elapsedHere`), then forces what each look finds, until one finds nothing or
 * `FORCE_LANDS_WITHIN` is over. It is the only code that waits for a job to end. Gives whether something was still
 * left then.
 */
export async function climb<Held>(
  steps: Steps<Held>,
  grace: number,
  at: Clock = clock,
): Promise<boolean> {
  let { stop } = rung(steps, "term", undefined, at);
  const { asked } = stop;
  while (elapsedHere(asked, at.now()) < grace && rung(steps, undefined, stop, at).still)
    await Bun.sleep(LOOK_EVERY);
  const forcing = at.now();
  for (;;) {
    const forced = rung(steps, "kill", stop, at);
    if (!forced.still) return false;
    stop = forced.stop;
    if (elapsedHere(forcing, at.now()) >= FORCE_LANDS_WITHIN) return true;
    await Bun.sleep(LOOK_EVERY);
  }
}

/** One step of the same stop for who does not wait on it: a sweep, whose transaction claimed it. */
export function step<Held>(steps: Steps<Held>, name: StopStep): void {
  rung(steps, name, undefined, clock);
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
