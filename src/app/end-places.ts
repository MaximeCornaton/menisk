import { NoAnswer } from "../adapters/no-answer.ts";
import { membersOf, startTimes, stopMembers, stopTree } from "../adapters/processes.ts";
import type { QueueStore, StoredJob } from "../adapters/queue-store.ts";
import { type Alive, isAbandoned, isFree, isLeftBehind, PATIENCE } from "../domain/end-of-place.ts";
import type { ProcessIdentity } from "../domain/processes.ts";

/** For each job with a container whose watchers are gone: whether it holds members, or cannot be read. */
export type Held = ReadonlyMap<number, boolean>;

/**
 * What a sweep reads outside of the transaction that decides, since it takes milliseconds or seconds:
 * the commands to stop, and what the containers still hold.
 */
export async function settle(store: QueueStore): Promise<Held> {
  await stopLeftBehind(store);
  return watchContainers(store);
}

/**
 * Stops the commands that a `menisk run` killed outright left behind, once their limit has passed.
 * The only case where a process stops something that is not its own child. It takes seconds, so it
 * comes before the transaction that decides, never inside. A job with a container is not one of them.
 */
export async function stopLeftBehind(store: QueueStore, { grace } = PATIENCE): Promise<void> {
  const jobs = store.transaction(() => followed(store, new Map()));
  const left = jobs.filter(({ job, alive }) => isLeftBehind(job, alive, Date.now()));
  await Promise.all(left.map(({ job }) => job.command && stopTree(job.command, grace)));
}

/**
 * Asks each container whose wrapper and guard are both gone what it holds, and stops the one that is
 * past its limit and its last wait: nobody else will. Only a container that has no watcher is touched, and
 * only through its leader's pid and start, so a stranger is never named.
 */
export function watchContainers(
  store: QueueStore,
  members: typeof membersOf = membersOf,
  stop: typeof stopMembers = stopMembers,
  { grace } = PATIENCE,
): Held {
  const jobs = store.transaction(() => followed(store, new Map()));
  const held = new Map<number, boolean>();
  for (const { job, alive } of jobs) {
    if (!job.container || alive.wrapper || alive.command) continue;
    try {
      const holds = members(job.container, job).length > 0;
      held.set(job.id, holds);
      if (holds && isAbandoned(job, { ...alive, members: true }, Date.now())) {
        // One sweeper acts on each step, and none waits: TERM now, KILL at a later sweep once the grace passed.
        const now = Date.now();
        const step = store.transaction(() => store.claimStop(job.id, now, grace));
        if (step) stop(job.container, job, step === "kill");
      }
    } catch (error) {
      if (!(error instanceof NoAnswer)) throw error;
      // Not told is not "none": its place is held, and asked again at the next sweep.
      held.set(job.id, true);
    }
  }
  return held;
}

/**
 * The jobs whose place has ended, and those left behind (a command that outlived its limit and its
 * `menisk run`), by id, at `now`. Reads only: for who looks, and for the sweep that frees the first.
 */
export function placesAt(
  store: QueueStore,
  held: Held = new Map(),
  now = Date.now(),
): { ended: Set<number>; leftBehind: Set<number> } {
  const jobs = followed(store, held);
  const idsWhere = (test: (job: StoredJob, alive: Alive) => boolean) =>
    new Set(jobs.filter(({ job, alive }) => test(job, alive)).map(({ job }) => job.id));
  return {
    ended: idsWhere((job, alive) => isFree(job, alive, now)),
    leftBehind: idsWhere((job, alive) => isLeftBehind(job, alive, now)),
  };
}

/** Frees the places that have ended, in the transaction that gives them to others. */
export function freePlaces(store: QueueStore, held: Held = new Map()): void {
  for (const id of placesAt(store, held).ended) store.remove(id);
  store.forgetOrphanContainers();
}

/**
 * Every job, and what lives of it. A pid may already be another process. A container that was not read
 * (its watchers lived then) holds until the next sweep.
 */
function followed(store: QueueStore, held: Held): { job: StoredJob; alive: Alive }[] {
  const jobs = store.jobs();
  const ending = store.stopping();
  const born = startTimes(
    jobs.flatMap((job) => [job.pid, ...(job.command ? [job.command.pid] : [])]),
  );
  const lives = (one: ProcessIdentity | null) => one !== null && born.get(one.pid) === one.born;
  return jobs.map((job) => ({
    job,
    alive: {
      wrapper: lives(job),
      command: lives(job.command),
      members: job.container ? (held.get(job.id) ?? true) : undefined,
      ending: job.container ? ending.has(job.id) : undefined,
    },
  }));
}
