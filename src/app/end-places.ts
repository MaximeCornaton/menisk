import { startTimes, stillRuns, stopTree } from "../adapters/processes.ts";
import type { QueueStore, StoredJob } from "../adapters/queue-store.ts";
import { type Alive, isFree, isLeftBehind, PATIENCE } from "../domain/end-of-place.ts";
import type { ProcessIdentity } from "../domain/processes.ts";

/**
 * Stops the commands that a `menisk run` killed outright left behind, once their limit has passed.
 * The only case where a process stops something that is not its own child. It takes seconds, so it
 * comes before the transaction that decides, never inside.
 */
export async function stopLeftBehind(store: QueueStore, { grace } = PATIENCE): Promise<void> {
  const jobs = store.transaction(() => followed(store));
  const left = jobs.filter(({ job, alive }) => isLeftBehind(job, alive, Date.now()));
  await Promise.all(left.map(({ job }) => job.command && stopTree(job.command, grace)));
}

/** Frees the places that have ended, in the transaction that gives them to others. */
export function freePlaces(store: QueueStore): void {
  for (const { job, alive } of followed(store)) {
    if (isFree(job, alive, Date.now())) store.remove(job.id);
  }
}

/** Every job, and which of its two processes live. A pid may already be another process. */
function followed(store: QueueStore): { job: StoredJob; alive: Alive }[] {
  const jobs = store.jobs();
  const born = startTimes(
    jobs.flatMap((job) => [job.pid, ...(job.command ? [job.command.pid] : [])]),
  );
  const lives = (one: ProcessIdentity | null) => one !== null && born.get(one.pid) === one.born;
  // The command has not ended while a process it created lives, even if the command itself has.
  const runs = (one: ProcessIdentity | null) => one !== null && (lives(one) || stillRuns(one));
  return jobs.map((job) => ({ job, alive: { wrapper: lives(job), command: runs(job.command) } }));
}
