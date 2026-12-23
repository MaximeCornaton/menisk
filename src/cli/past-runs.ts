import { readRuns } from "../adapters/queue-store.ts";
import { meniskFile } from "./menisk-file.ts";

/** Milliseconds a reader waits for the queue: the hook is on the way of every command, a person asks once. */
export const HOOK_WAIT = 50;
export const PERSON_WAIT = 5_000;

/**
 * What the past runs of a task, and of commands of its kind, taught, read creating nothing, and waiting `wait` for the queue at most.
 * The one reader for what only looks at the queue: the hook, its refusal and `explain`.
 */
export const pastRuns = (wait: number) => (task: string) =>
  readRuns(meniskFile("queue.db"), task, wait);
