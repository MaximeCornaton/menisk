import { readLimits } from "../adapters/machine.ts";
import { isForGood, NoAnswer, RefusedFact, Unsupported, Unusable } from "../adapters/no-answer.ts";
import type { JobMark } from "../domain/job-mark.ts";
import type { Limits } from "../domain/machine.ts";
import type { PlaceBeside } from "../domain/place-beside.ts";
import { runLives } from "./job-mark.ts";
import type { Pauses } from "./next-poll.ts";

/** The job runs in the place of the one around it, and has none of its own. */
export interface Inside {
  outcome: "inside";
  /** What the machine allows its workers, undefined where the machine cannot be read. */
  limits: Limits | undefined;
}

/** The command runs beside the queue; `reason` says why. */
export interface Beside {
  outcome: "beside";
  reason: string;
  limits: Limits | undefined;
}

/** This process was asked to stop while it waited. */
export interface Stopped {
  outcome: "stopped";
}

/** What an ask of the queue gives: its answer, or why none will come. */
export type Asked<Answer> = { outcome: "answered"; answer: Answer } | Inside | Beside | Stopped;

/** What the wait for the place beside the queue needs. */
interface BesideWaiting {
  placeBeside: PlaceBeside;
  /** The pauses of the job that asks, which a stop ends. */
  pauses: Pauses;
  say: (text: string) => void;
  /** Whether this `menisk run` has its name, asked once the queue gave no answer: the caller alone asks the system. */
  named: () => boolean;
}

/**
 * The one door to what needs the queue: asks it, and says what a job does when it cannot answer.
 *
 * - A job whose `menisk run` lives around it starts at once: it is in the place of that one.
 * - A system that can never be read (`Unsupported`) leaves no order to keep: the command starts.
 * - A file of Menisk that cannot be used (`Unusable`), or a fact the system refuses (`RefusedFact`), leaves one place
 *   beside the queue: the job takes it, or waits for it, asking the queue first at each poll, so that a queue put
 *   right takes it back. Where there is no such place, the command starts.
 * - A run that has no name (`named`) takes no turn: its command starts. What runs inside it could not be told that it
 *   is inside, and would wait for a place that is held until it ends.
 */
export async function orBeside<Answer>(
  mark: JobMark,
  ask: () => Answer | Promise<Answer>,
  { placeBeside, pauses, say, named }: BesideWaiting,
): Promise<Asked<Answer>> {
  let waited = false;
  for (;;) {
    try {
      return { outcome: "answered", answer: await ask() };
    } catch (error) {
      if (!isForGood(error)) throw error;
      // What the queue runs cannot be asked of it now.
      if (runLives(mark)) return { outcome: "inside", limits: toldLimits() };
      const takesTurns = (error instanceof Unusable || error instanceof RefusedFact) && named();
      if (!(takesTurns && placeBeside.take() === "held"))
        return { outcome: "beside", reason: error.message, limits: toldLimits() };
      if (!waited) say(`${error.message}, so it waits for the command beside the queue`);
      waited = true;
      if (await pauses.poll()) return { outcome: "stopped" };
    }
  }
}

/** What the machine allows without the queue, undefined where it does not tell. */
function toldLimits(): Limits | undefined {
  try {
    return readLimits();
  } catch (error) {
    if (!(error instanceof NoAnswer || error instanceof Unsupported)) throw error;
    return undefined;
  }
}
