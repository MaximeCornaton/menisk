import { clock } from "../adapters/clock.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { membersOf, startTimes, stopMembers, stopTree } from "../adapters/processes.ts";
import type { QueueStore, StoredJob } from "../adapters/queue-store.ts";
import type { Act } from "../domain/acts.ts";
import type { Reading } from "../domain/awake.ts";
import {
  type Alive,
  isAbandoned,
  isAlive,
  isLeftBehind,
  PATIENCE,
  type Patience,
  placesEnded,
  type Stop,
  type Stranded,
  stepDue,
} from "../domain/end-of-place.ts";
import { present } from "../domain/present.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import { blocking } from "./while-busy.ts";

/** What a container whose watchers are gone holds: members, none, or it could not be read (which holds as much). */
export type Holding = "holds" | "empty" | "unread";

/** For each job with a container whose watchers are gone, what it holds. */
export type Held = ReadonlyMap<number, Holding>;

/** A job with what the system says of its processes. What a container holds is told apart, by `Held`. */
export type Followed = { job: StoredJob; alive: Alive };

/** How the system is asked and told about the processes of a job, and how long a stop may take: ports. */
export interface Sweeping {
  members: typeof membersOf;
  stop: typeof stopMembers;
  patience: Patience;
}

const SYSTEM: Sweeping = { members: membersOf, stop: stopMembers, patience: PATIENCE };

/** Every job, and what lives of it. A pid may already be another process. */
export function followed(jobs: readonly StoredJob[], stops: ReadonlyMap<number, Stop>): Followed[] {
  const born = startTimes(
    jobs.flatMap((job) => [job.pid, ...(job.command ? [job.command.pid] : [])]),
  );
  const lives = (one: ProcessIdentity | null) => one !== null && born.get(one.pid) === one.born;
  return jobs.map((job) => {
    const stop = stops.get(job.id);
    return {
      job,
      alive: {
        wrapper: lives(job),
        command: lives(job.command),
        ending: job.container ? stop !== undefined && !stop.forced : undefined,
      },
    };
  });
}

/** By id, what lives of each job, from what its container was read to hold. */
export function aliveOf(jobs: readonly Followed[], held: Held): Map<number, Alive> {
  return new Map(
    jobs.map(({ job, alive }) => [
      job.id,
      { ...alive, members: job.container ? held.get(job.id) !== "empty" : undefined },
    ]),
  );
}

/**
 * What a sweep found of the jobs it was given. `outdated`: it stopped a command, or a step of a stop was due (taken
 * here or by another sweeper), so the jobs have changed since they were looked at and who judged from that look has
 * to look again.
 */
export interface Swept {
  jobs: Followed[];
  held: Held;
  outdated: boolean;
}

/**
 * What a sweep does of the jobs of a look, outside of any transaction that decides, since it takes milliseconds or
 * seconds: it stops the commands left behind, reads what the containers hold and stops the one that is abandoned.
 */
export async function sweep(
  store: QueueStore,
  act: Act,
  jobs: readonly StoredJob[],
  stops: ReadonlyMap<number, Stop>,
  sweeping: Sweeping = SYSTEM,
): Promise<Swept> {
  const found = followed(jobs, stops);
  const stoppedLeftBehind = await stopLeftBehind(found, sweeping);
  const { held, stepWasDue } = watchContainers(store, act, found, stops, sweeping);
  return { jobs: found, held, outdated: stoppedLeftBehind || stepWasDue };
}

/**
 * Stops the commands that a `menisk run` killed outright left behind, once their limit has passed, and says whether
 * there was one. The only case where a process stops something that is not its own child. A job with a container is
 * not one of them.
 */
async function stopLeftBehind(jobs: Followed[], { patience }: Sweeping): Promise<boolean> {
  const left = judged(jobs, new Map(), clock.now()).filter(({ leftBehind }) => leftBehind);
  await Promise.all(left.map(({ job }) => job.command && stopTree(job.command, patience.grace)));
  return left.length > 0;
}

function holdingsOf(jobs: readonly Followed[], members: typeof membersOf): Held {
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
function watchContainers(
  store: QueueStore,
  act: Act,
  jobs: Followed[],
  stops: ReadonlyMap<number, Stop>,
  { members, stop, patience }: Sweeping,
): { held: Held; stepWasDue: boolean } {
  const held = holdingsOf(jobs, members);
  const now = clock.now();
  let stepWasDue = false;
  for (const { job } of judged(jobs, held, now).filter(({ abandoned }) => abandoned)) {
    // No lock for a step that is not due. One sweeper acts on each step, and none waits: TERM now, KILL at a
    // later sweep once the grace passed.
    if (!job.container || !stepDue(stops.get(job.id), now, patience.grace)) continue;
    stepWasDue = true;
    const step = blocking(act, (attempt) =>
      store.writeAct(attempt, () => store.claimStop(job.id, now, patience.grace)),
    );
    if (!step) continue;
    stop(job.container, job, step === "kill");
  }
  return { held, stepWasDue };
}

/**
 * Each job with what the rules of a sweep say of it at a reading: the one place where `isLeftBehind` and
 * `isAbandoned` are applied, for the sweep and for who only looks. An abandoned container is one whose members
 * were read: one that could not be read is never judged.
 */
function judged(jobs: readonly Followed[], held: Held, now: Reading) {
  const alive = aliveOf(jobs, held);
  return jobs.map(({ job }) => {
    const seen = present(alive.get(job.id), "facts of a job");
    return {
      job,
      alive: isAlive(seen),
      leftBehind: isLeftBehind(job, seen, now),
      abandoned: held.get(job.id) === "holds" && isAbandoned(job, seen, now),
      unread: held.get(job.id) === "unread",
    };
  });
}

/**
 * For who looks and does not sweep: the containers nobody watches are read here, in the same reading as the jobs,
 * since a screen that decides nothing has nobody else to read them.
 */
export function placesSeen(
  jobs: readonly StoredJob[],
  stops: ReadonlyMap<number, Stop>,
  members: typeof membersOf = membersOf,
  now = clock.now(),
): Places {
  const found = followed(jobs, stops);
  const held = holdingsOf(found, members);
  const seen = judged(found, held, now);
  const idsWhere = (test: (one: (typeof seen)[number]) => boolean) =>
    new Set(seen.filter(test).map(({ job }) => job.id));
  return {
    ended: placesEnded(jobs, aliveOf(found, held), now),
    alive: idsWhere((one) => one.alive),
    stranded: new Map(
      seen.flatMap(({ job, leftBehind, abandoned, unread }): [number, Stranded][] =>
        leftBehind
          ? [[job.id, "left behind"]]
          : abandoned
            ? [[job.id, "abandoned"]]
            : unread
              ? [[job.id, "cannot be read"]]
              : [],
      ),
    ),
  };
}

/**
 * What a look at the jobs finds, by id. `ended`: the place is free (admission does not count the job). `alive`:
 * something of the job lives, so a view shows it, counted or not. `stranded`: the one word for a job nobody watches.
 */
type Places = { ended: Set<number>; alive: Set<number>; stranded: Map<number, Stranded> };

/** Frees the places that have ended, in the transaction that gives them to others. */
export function freePlaces(store: QueueStore, ended: Iterable<number>): void {
  for (const id of ended) store.remove(id);
  store.forgetOrphanContainers();
}
