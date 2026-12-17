import type { QueueStore } from "../adapters/queue-store.ts";
import { type Day, summarize } from "../domain/history.ts";

/** What the queue did since `since` (epoch milliseconds). */
export function historyReport(store: QueueStore, since: number): Day {
  return summarize(store.finishedSince(since));
}
