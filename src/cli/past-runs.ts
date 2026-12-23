import { BUSY_LATER, openReading } from "../adapters/queue-store.ts";
import { readRuns } from "../app/read-runs.ts";
import type { Act } from "../domain/acts.ts";
import type { Past } from "../domain/estimate.ts";
import { meniskFile } from "./menisk-file.ts";
import { processConnections } from "./process-acts.ts";

/**
 * What the past runs of a task, and of commands of its kind, taught, read creating nothing, within the budget of
 * `act`. The one reader for what only looks at the queue: the hook, its refusal and `explain`.
 */
export const pastRuns =
  (act: Act) =>
  (task: string): Past =>
    readRuns(() => openReading(meniskFile("queue.db"), processConnections, BUSY_LATER), act, task);
