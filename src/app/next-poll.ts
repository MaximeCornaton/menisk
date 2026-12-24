import { within } from "../adapters/within.ts";
import { POLL } from "../domain/queue.ts";

/** Waits until it is time to ask again, unless `end` comes first: what it gives is then given. */
export function nextPoll<T>(end: Promise<T>): Promise<T | undefined> {
  return within(POLL, end);
}

/** The pauses of a job between two asks, which a stop ends: each tells whether this process was asked to stop. */
export function pausesUntil(stopped: Promise<NodeJS.Signals>) {
  const asked = stopped.then((): true => true);
  return {
    /** Until the next ask, or the stop. */
    poll: async () => (await nextPoll(asked)) === true,
    /** No wait: whether the stop was asked. */
    now: async () => (await within(0, asked)) === true,
  };
}

export type Pauses = ReturnType<typeof pausesUntil>;
