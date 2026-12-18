import { anyLives, startTimes, stopTree } from "../adapters/processes.ts";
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
  await Promise.all(left.map(({ job }) => stopTree(processesOf(job), grace)));
}

/** Frees the places that have ended, in the transaction that gives them to others. */
export function freePlaces(store: QueueStore): void {
  for (const { job, alive } of followed(store)) {
    if (isFree(job, alive, Date.now())) store.remove(job.id);
  }
}

/**
 * The processes a place belongs to once its `menisk run` is gone: the command and what it had created when
 * that `menisk run` last looked. Named by pid and start: a pid alone is given again to another process.
 */
function processesOf({ command, tree }: StoredJob): ProcessIdentity[] {
  const all = command ? [command, ...tree] : tree;
  return all.filter(
    (one, at) => all.findIndex(({ pid, born }) => pid === one.pid && born === one.born) === at,
  );
}

/**
 * Every job, and which of its two processes live. A pid may already be another process. The system is read
 * for the processes that were named, never walked: a job whose `menisk run` lives is not looked at further.
 */
function followed(store: QueueStore): { job: StoredJob; alive: Alive }[] {
  const jobs = store.jobs();
  const born = startTimes(jobs.map((job) => job.pid));
  return jobs.map((job) => {
    const wrapper = born.get(job.pid) === job.born;
    // The command has not ended while a process it had created lives, even if the command itself has.
    const command = wrapper
      ? job.command
        ? anyLives([job.command])
        : false
      : anyLives(processesOf(job));
    return { job, alive: { wrapper, command } };
  });
}
