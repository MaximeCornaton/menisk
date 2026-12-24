import { readCapacity } from "../adapters/machine.ts";
import { NoAnswer, Unsupported, Unusable } from "../adapters/no-answer.ts";
import type { JobMark } from "../domain/job-mark.ts";
import type { Capacity } from "../domain/machine.ts";
import type { PlaceBeside } from "../domain/place-beside.ts";
import { runsInside } from "./job-mark.ts";
import { pausesUntil } from "./next-poll.ts";

/** The job runs in the place of the one around it, and has none of its own. */
export interface Inside {
  outcome: "inside";
  /** What the machine allows its workers, undefined where the machine cannot be read. */
  capacity: Capacity | undefined;
}

/** The command runs beside the queue; `reason` says why. */
export interface Beside {
  outcome: "beside";
  reason: string;
  capacity: Capacity | undefined;
}

/** This process was asked to stop while it waited. */
export interface Stopped {
  outcome: "stopped";
}

/** What an ask of the queue gives: its answer, or why none will come. */
export type Asked<Answer> = { outcome: "answered"; answer: Answer } | Inside | Beside | Stopped;

/** What the wait for the place beside the queue needs. */
export interface BesideWaiting {
  placeBeside: PlaceBeside;
  /** Settles when this process is asked to stop. */
  stopped: Promise<NodeJS.Signals>;
  say: (text: string) => void;
}

/**
 * The one door to what needs the queue: asks it, and says what a job does when it cannot answer.
 *
 * - A job inside a job that runs starts at once: it is in the place of that one.
 * - A system that can never be read (`Unsupported`) leaves no order to keep: the command starts.
 * - A file of Menisk that cannot be used (`Unusable`) leaves one place beside the queue: the job takes it, or waits
 *   for it, asking the queue first at each poll, so that a queue put right takes it back. Where there is no such
 *   place, the command starts.
 */
export async function orBeside<Answer>(
  mark: JobMark,
  ask: () => Answer | Promise<Answer>,
  { placeBeside, stopped, say }: BesideWaiting,
): Promise<Asked<Answer>> {
  const pauses = pausesUntil(stopped);
  let waited = false;
  for (;;) {
    try {
      return { outcome: "answered", answer: await ask() };
    } catch (error) {
      if (!(error instanceof Unsupported)) throw error;
      // What the queue runs cannot be asked of it now.
      if (runsInside(mark, () => undefined)) return { outcome: "inside", capacity: toldCapacity() };
      if (!(error instanceof Unusable && placeBeside.take() === "held"))
        return { outcome: "beside", reason: error.message, capacity: toldCapacity() };
      if (!waited) say(`${error.message}, so it waits for the command beside the queue`);
      waited = true;
      if (await pauses.poll()) return { outcome: "stopped" };
    }
  }
}

/** What the machine allows without the queue, undefined where it does not tell. */
function toldCapacity(): Capacity | undefined {
  try {
    return readCapacity();
  } catch (error) {
    if (!(error instanceof NoAnswer || error instanceof Unsupported)) throw error;
    return undefined;
  }
}
