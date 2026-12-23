import type { QueueReads } from "../adapters/queue-store.ts";
import { type Day, summarize } from "../domain/history.ts";

/** What the queue did since `since` (epoch milliseconds). */
export function historyReport(store: QueueReads, since: number): Day {
  return summarize(store.finishedSince(since));
}
