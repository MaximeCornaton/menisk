import { readRuns } from "../adapters/queue-store.ts";
import { meniskFile } from "./menisk-file.ts";

/**
 * What the past runs of a task taught, read without waiting and without creating anything. The one
 * reader for what only looks at the queue: the hook, its refusal and `explain`.
 */
export const pastRuns = (task: string) => readRuns(meniskFile("queue.db"), task);
