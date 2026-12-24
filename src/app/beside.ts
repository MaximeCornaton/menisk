import { Unsupported, Unusable } from "../adapters/no-answer.ts";
import { within } from "../adapters/within.ts";
import type { PlaceBeside } from "../domain/place-beside.ts";
import { BESIDE_JOB, POLL } from "../domain/queue.ts";

/** The command runs beside the queue; `reason` says why. */
export interface Beside {
  outcome: "beside";
  reason: string;
}

/** This process was asked to stop while it waited. */
export interface Stopped {
  outcome: "stopped";
}

/** What an ask of the queue gives: its answer, or why none will come. */
export type Asked<Answer> = { outcome: "answered"; answer: Answer } | Beside | Stopped;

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
 * - A job inside a command beside the queue runs beside at once, and asks neither: its parent holds the place.
 * - A system that can never be read (`Unsupported`) leaves no order to keep: the command starts.
 * - A file of Menisk that cannot be used (`Unusable`) leaves one place beside the queue: the job takes it, or waits
 *   for it, asking the queue first at each poll, so that a queue put right takes it back. Where there is no such
 *   place, or where the job has a parent, whose room it is in, the command starts.
 */
export async function orBeside<Answer>(
  parent: number | undefined,
  ask: () => Answer | Promise<Answer>,
  { placeBeside, stopped, say }: BesideWaiting,
): Promise<Asked<Answer>> {
  if (parent === BESIDE_JOB) return { outcome: "beside", reason: "its parent is beside the queue" };
  // Made when the wait begins, once: a poll that is answered listens for nothing.
  let stopRequest: Promise<boolean> | undefined;
  for (;;) {
    try {
      return { outcome: "answered", answer: await ask() };
    } catch (error) {
      if (!(error instanceof Unsupported)) throw error;
      const waits =
        error instanceof Unusable && parent === undefined && placeBeside.take() === "held";
      if (!waits) return { outcome: "beside", reason: error.message };
      if (!stopRequest) {
        say(`${error.message}, so it waits for the command beside the queue`);
        stopRequest = stopped.then(() => true);
      }
      if (await within(POLL, stopRequest)) return { outcome: "stopped" };
    }
  }
}
