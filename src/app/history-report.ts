import { type Day, summarize } from "../domain/history.ts";
import type { QueueReading } from "../domain/stored-queue.ts";

/** What the queue did since `since` (epoch milliseconds). */
export function historyReport(store: Pick<QueueReading, "history">, since: number): Day {
  return summarize(store.history.finishedSince(since));
}
