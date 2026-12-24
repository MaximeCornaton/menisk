import { Unsupported, Unusable } from "../adapters/no-answer.ts";
import type { JobMark } from "../domain/job-mark.ts";
import type { PlaceBeside } from "../domain/place-beside.ts";
import { runsInside } from "./job-mark.ts";
import { nextPoll } from "./next-poll.ts";

/** The command runs beside the queue; `reason` says why. */
export interface Beside {
  outcome: "beside";
  reason: string;
  /** It runs inside a job that runs, in the place of that one: it has none of its own, and no row. */
  inside: boolean;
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
 * - A job inside a job that runs beside the queue starts at once: it is in the place of that one.
 * - A system that can never be read (`Unsupported`) leaves no order to keep: the command starts.
 * - A file of Menisk that cannot be used (`Unusable`) leaves one place beside the queue: the job takes it, or waits
 *   for it, asking the queue first at each poll, so that a queue put right takes it back. Where there is no such
 *   place, the command starts.
 */
export async function orBeside<Answer>(
  parent: JobMark | undefined,
  ask: () => Answer | Promise<Answer>,
  { placeBeside, stopped, say }: BesideWaiting,
): Promise<Asked<Answer>> {
  // Made when the wait begins, once: a poll that is answered listens for nothing.
  let stopRequest: Promise<boolean> | undefined;
  for (;;) {
    try {
      return { outcome: "answered", answer: await ask() };
    } catch (error) {
      if (!(error instanceof Unsupported)) throw error;
      // What the queue runs cannot be asked of it now.
      const inside = runsInside(parent, []);
      const waits = !inside && error instanceof Unusable && placeBeside.take() === "held";
      if (!waits) return { outcome: "beside", reason: error.message, inside };
      if (!stopRequest) {
        say(`${error.message}, so it waits for the command beside the queue`);
        stopRequest = stopped.then(() => true);
      }
      if (await nextPoll(stopRequest)) return { outcome: "stopped" };
    }
  }
}
