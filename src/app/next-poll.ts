import { within } from "../adapters/within.ts";
import { pauseBeforeAsk } from "../domain/queue.ts";

/**
 * Waits until it is time to ask again, unless `end` comes first: what it gives is then given. A queued job gives its
 * `place`.
 */
export function nextPoll<T>(end: Promise<T>, place?: number): Promise<T | undefined> {
  return within(pauseBeforeAsk(place), end);
}

/** The pauses of a job between two asks, which a stop ends: each tells whether this process was asked to stop. */
export function pausesUntil(stopped: Promise<NodeJS.Signals>) {
  const asked = stopped.then((): true => true);
  return {
    /** Until the next ask, or the stop. A queued job gives its `place`. */
    poll: async (place?: number) => (await nextPoll(asked, place)) === true,
    /** No wait: whether the stop was asked. */
    now: async () => (await within(0, asked)) === true,
  };
}

export type Pauses = ReturnType<typeof pausesUntil>;
