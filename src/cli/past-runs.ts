import { readRuns } from "../app/read-runs.ts";
import type { Act } from "../domain/acts.ts";
import type { Past } from "../domain/estimate.ts";
import { queueReader } from "./queue-file.ts";

/**
 * What the past runs of a task, and of commands of its kind, taught, read creating nothing, within the budget of
 * `act`. The one reader for what only looks at the queue: the hook, its refusal and `explain`.
 */
export const pastRuns =
  (act: Act) =>
  (task: string): Past =>
    readRuns(() => queueReader("try again"), act, task);
