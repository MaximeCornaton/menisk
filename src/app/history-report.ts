import { type Day, summarize } from "../domain/history.ts";
import type { Window } from "../domain/retention.ts";
import type { QueueReading } from "../domain/stored-queue.ts";

/** What the queue did in `window`. */
export function historyReport(store: Pick<QueueReading, "history">, window: Window): Day {
  return summarize(store.history.finishedIn(window));
}
