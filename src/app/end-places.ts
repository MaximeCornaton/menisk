import { type Clock, clock } from "../adapters/clock.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { heldOfCommand, livingAmong, membersOf, stepJob } from "../adapters/processes.ts";
import type { Act } from "../domain/acts.ts";
import type { Reading } from "../domain/awake.ts";
import {
  type Alive,
  isAbandoned,
  isAlive,
  isLeftBehind,
  isWatched,
  PATIENCE,
  placesEnded,
  type Stranded,
  stepDue,
} from "../domain/end-of-place.ts";
import { present } from "../domain/present.ts";
import { Roster, textOf } from "../domain/processes.ts";
import { merged, type StopState } from "../domain/stop-record.ts";
import type { StoredJob, StoredQueue } from "../domain/stored-queue.ts";
import { blocking } from "./while-busy.ts";

/** What of the queue a sweep takes. */
export type SweepStore = Pick<StoredQueue, "writeAct" | "jobs">;

/** What a job whose watchers are gone holds: members, none, or it could not be read (which holds as much). */
type Holding = "holds" | "empty" | "unread";

/**
 * For each job that nobody watches and whose processes were read, what it holds, by its run (`textOf`): a reading
 * outlives the look it was made from, and an id may then be another row's.
 */
export type Held = ReadonlyMap<string, Holding>;

/** A job with what the system says of its processes. What it holds is told apart, by `Held`. */
export interface Followed {
  job: StoredJob;
  /** With its stop as its row holds it, when one is written down. */
  alive: Alive & { stop: StopState | undefined };
  /** What its stop found and still lives: a look of the job goes on from there. */
  roster: Roster;
}

/** How a sweep reads and signals the system: ports. */
export interface Sweeping {
  members: typeof membersOf;
  step: typeof stepJob;
}

const SYSTEM: Sweeping = { members: membersOf, step: stepJob };

/** Every job, and what lives of it. A pid may already be another process. */
export function followed(
  jobs: readonly StoredJob[],
  stops: ReadonlyMap<number, StopState>,
): Followed[] {
  const found = [...stops.values()].flatMap((stop) => stop.found);
  const lives = livingAmong([...jobs, ...jobs.map((job) => job.command), ...found]);
  return jobs.map((job) => {
    const stop = stops.get(job.id);
    return {
      job,
      alive: {
        wrapper: lives(job),
        command: lives(job.command),
        contained: job.container !== null,
        stop,
      },
      roster: new Roster(stop?.found.filter(lives)),
    };
  });
}

/** Whether more than its command may be held: it has a container, or a stop was written down for it. */
function isTracked({ job, alive }: Followed): boolean {
  return job.container !== null || alive.stop !== undefined;
}

/**
 * By id, what lives of each job, from what was read to be held. A job that was not read holds, as one that could not
 * be read does; so does what its stop found and still lives, whatever the reading missed: what was read may be older
 * than what is stored now, when another sweep began the stop in between.
 */
export function aliveOf(jobs: readonly Followed[], held: Held): Map<number, Alive> {
  return new Map(
    jobs.map((one) => {
      const holds = held.get(textOf(one.job)) !== "empty" || one.roster.found().length > 0;
      return [one.job.id, { ...one.alive, members: isTracked(one) ? holds : undefined }];
    }),
  );
}

/**
 * What a sweep found of the jobs it was given. `outdated`: the row of a stop says more than the look had (written here
 * or by another sweeper), or its job is gone, so who judged from that look has to look again.
 */
interface Swept {
  jobs: Followed[];
  held: Held;
  outdated: boolean;
}

/**
 * What a sweep does of the jobs of a look, outside of any transaction that decides, since it takes milliseconds: it
 * reads what the jobs nobody watches hold, and takes the abandoned ones (`isAbandoned`) one step further in their
 * stop. The only case where a process stops something that is not its own child. Such a stop is made of the looks of
 * many sweeps, each perhaps another process. No sweeper waits: TERM now, by one of them, then KILL at each later
 * sweep once the grace passed.
 */
export function sweep(
  store: SweepStore,
  act: Act,
  jobs: readonly StoredJob[],
  stops: ReadonlyMap<number, StopState>,
  { members, step }: Sweeping = SYSTEM,
  at: Clock = clock,
): Swept {
  const found = followed(jobs, stops);
  const now = at.now();
  const held = holdingsOf(found, members, now);
  let outdated = false;
  for (const { one } of judged(found, held, now).filter(({ abandoned }) => abandoned)) {
    if (!hasWork(one, at.now())) continue;
    const made = blocking(act, (attempt) =>
      store.writeAct(attempt, () => written(store, one, step, at)),
    );
    made.send();
    outdated ||= made.news;
  }
  return { jobs: found, held, outdated };
}

/** The pids a job holds now beside its `menisk run`, what its stop found included. Throws `NoAnswer`. */
export function pidsHeld(
  { job, roster }: Followed,
  members: typeof membersOf = membersOf,
): number[] {
  return job.container ? members(job.container, job, roster) : heldOfCommand(job.command, roster);
}

/** The one look of a sweep at each job that nobody watches, kept in its roster. */
function holdingsOf(jobs: readonly Followed[], members: typeof membersOf, now: Reading): Held {
  const held = new Map<string, Holding>();
  for (const one of jobs) {
    const { job, alive } = one;
    if (isWatched(job, alive, now)) continue;
    if (!isTracked(one) && !isLeftBehind(job, alive, now)) continue;
    try {
      const found = pidsHeld(one, members);
      held.set(textOf(job), found.length > 0 ? "holds" : "empty");
    } catch (error) {
      if (!(error instanceof NoAnswer)) throw error;
      // Not told is not "none": its place is held, and asked again at the next sweep.
      held.set(textOf(job), "unread");
    }
  }
  return held;
}

/**
 * Whether a sweep has something to do for an abandoned job: a step that is due, or a find its row lacks (`merged`,
 * for which a job with no stop written lacks all).
 */
function hasWork({ alive: { stop }, roster }: Followed, now: Reading): boolean {
  const news = { asked: now, killDue: null, found: roster.found() };
  return stepDue(stop, now, PATIENCE.grace) !== undefined || merged(stop, news) !== undefined;
}

/**
 * The one look a sweep signals from, made with the queue held: what starts while the sweep waits for it is seen, and
 * what is due is read from the row, which another sweep may have written meanwhile. The written row is the claim of
 * the step, so the send it gives is for after the commit: nothing is signalled that is not committed first. `news`:
 * the look does not have what the row now says.
 */
function written(
  store: SweepStore,
  { job, alive, roster }: Followed,
  step: Sweeping["step"],
  at: Clock,
): { send: () => void; news: boolean } {
  const row = store.jobs.rowStop(job);
  if (!row) return { send: () => {}, news: true };
  const before = row.stop;
  const all = new Roster([...(before?.found ?? []), ...roster.found()]);
  const made = step(job.container, job.command, all, {
    before,
    step: stepDue(before, at.now(), PATIENCE.grace),
    at,
  });
  store.jobs.keepStop(job, made.stop);
  return { send: made.send, news: merged(alive.stop, made.stop) !== undefined };
}

/**
 * Each job with what the rules of a sweep say of it at a reading: the one place where `isLeftBehind` and
 * `isAbandoned` are applied, for the sweep and for who only looks.
 */
function judged(jobs: readonly Followed[], held: Held, now: Reading) {
  const alive = aliveOf(jobs, held);
  return jobs.map((one) => {
    const seen = present(alive.get(one.job.id), "facts of a job");
    return {
      one,
      job: one.job,
      alive: isAlive(seen),
      leftBehind: isLeftBehind(one.job, seen, now),
      abandoned: isAbandoned(one.job, seen, now),
      unread: held.get(textOf(one.job)) === "unread",
    };
  });
}

/**
 * For who looks and does not sweep: the jobs nobody watches are read here, in the same reading as the jobs, since a
 * screen that decides nothing has nobody else to read them.
 */
export function placesSeen(
  jobs: readonly StoredJob[],
  stops: ReadonlyMap<number, StopState>,
  members: typeof membersOf = membersOf,
  now = clock.now(),
): Places {
  const found = followed(jobs, stops);
  const held = holdingsOf(found, members, now);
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
          : unread
            ? [[job.id, "cannot be read"]]
            : abandoned
              ? [[job.id, "abandoned"]]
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
export function freePlaces(store: Pick<StoredQueue, "jobs">, ended: Iterable<number>): void {
  for (const id of ended) store.jobs.remove(id);
  store.jobs.forgetOrphanContainers();
}
