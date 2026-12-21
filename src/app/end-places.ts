import { NoAnswer } from "../adapters/no-answer.ts";
import { membersOf, startTimes, stopMembers, stopTree } from "../adapters/processes.ts";
import type { QueueStore, StoredJob } from "../adapters/queue-store.ts";
import { type Alive, isAbandoned, isFree, isLeftBehind, PATIENCE } from "../domain/end-of-place.ts";
import type { ProcessIdentity } from "../domain/processes.ts";

/** What a container whose watchers are gone holds: members, none, or it could not be read (which holds as much). */
export type Holding = "holds" | "empty" | "unread";

/** For each job with a container whose watchers are gone, what it holds. */
export type Held = ReadonlyMap<number, Holding>;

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
  const jobs = store.transaction(() => followed(store));
  const left = judged(jobs, new Map(), Date.now()).filter(({ leftBehind }) => leftBehind);
  await Promise.all(left.map(({ job }) => job.command && stopTree(job.command, grace)));
}

function holdingsOf(jobs: Followed[], members: typeof membersOf): Held {
  const held = new Map<number, Holding>();
  for (const { job, alive } of jobs) {
    if (!job.container || alive.wrapper || alive.command) continue;
    try {
      held.set(job.id, members(job.container, job).length > 0 ? "holds" : "empty");
    } catch (error) {
      if (!(error instanceof NoAnswer)) throw error;
      // Not told is not "none": its place is held, and asked again at the next sweep.
      held.set(job.id, "unread");
    }
  }
  return held;
}

/**
 * Reads what the containers hold and stops the one that is abandoned: past its limit and its last wait, with
 * nobody else to stop it.
 */
export function watchContainers(
  store: QueueStore,
  members: typeof membersOf = membersOf,
  stop: typeof stopMembers = stopMembers,
  { grace } = PATIENCE,
): Held {
  const jobs = store.transaction(() => followed(store));
  const held = holdingsOf(jobs, members);
  const now = Date.now();
  for (const { job } of judged(jobs, held, now).filter(({ abandoned }) => abandoned)) {
    if (!job.container) continue;
    // One sweeper acts on each step, and none waits: TERM now, KILL at a later sweep once the grace passed.
    const step = store.transaction(() => store.claimStop(job.id, now, grace));
    if (step) stop(job.container, job, step === "kill");
  }
  return held;
}

type Followed = { job: StoredJob; alive: Alive };

/**
 * Each job with what the rules of a sweep say of it at `now`: the one place where `isFree`, `isLeftBehind` and
 * `isAbandoned` are applied, for the sweep and for who only looks. An abandoned container is one whose members
 * were read: one that could not be read is never judged.
 */
function judged(jobs: Followed[], held: Held, now: number) {
  return jobs.map(({ job, alive }) => {
    const seen = { ...alive, members: job.container ? held.get(job.id) !== "empty" : undefined };
    return {
      job,
      free: isFree(job, seen, now),
      leftBehind: isLeftBehind(job, seen, now),
      abandoned: held.get(job.id) === "holds" && isAbandoned(job, seen, now),
    };
  });
}

/**
 * The jobs whose place has ended, those left behind (a command that outlived its limit and its `menisk run`)
 * and those abandoned (a container nobody watches that outlived its limit), by id, at `now`. Reads only.
 */
export function placesAt(store: QueueStore, held: Held = new Map(), now = Date.now()): Places {
  return placesIn(followed(store), held, now);
}

/**
 * The same, for who looks and does not sweep: the containers nobody watches are read here, in the same reading
 * as the jobs, since a screen that decides nothing has nobody else to read them.
 */
export function placesSeen(
  store: QueueStore,
  members: typeof membersOf = membersOf,
  now = Date.now(),
): Places {
  const jobs = followed(store);
  return placesIn(jobs, holdingsOf(jobs, members), now);
}

type Places = { ended: Set<number>; leftBehind: Set<number>; abandoned: Set<number> };

function placesIn(followed: Followed[], held: Held, now: number): Places {
  const jobs = judged(followed, held, now);
  const idsWhere = (test: (one: (typeof jobs)[number]) => boolean) =>
    new Set(jobs.filter(test).map(({ job }) => job.id));
  return {
    ended: idsWhere((one) => one.free),
    leftBehind: idsWhere((one) => one.leftBehind),
    abandoned: idsWhere((one) => one.abandoned),
  };
}

/** Frees the places that have ended, in the transaction that gives them to others. */
export function freePlaces(store: QueueStore, held: Held = new Map()): void {
  for (const id of placesAt(store, held).ended) store.remove(id);
  store.forgetOrphanContainers();
}

/**
 * Every job, and what lives of it. A pid may already be another process. What a container holds is told by
 * `judged`, from what was read: before that, it holds.
 */
function followed(store: QueueStore): Followed[] {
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
      members: job.container ? true : undefined,
      ending: job.container ? ending.has(job.id) : undefined,
    },
  }));
}
