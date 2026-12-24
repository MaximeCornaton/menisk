import { within } from "../adapters/within.ts";
import { POLL } from "../domain/queue.ts";

/** Waits until it is time to ask again, unless `end` comes first: what it gives is then given. */
export function nextPoll<T>(end: Promise<T>): Promise<T | undefined> {
  return within(POLL, end);
}
