import { type Clock, clock } from "../adapters/clock.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { heldOfCommand, membersOf, startTimes, stepJob } from "../adapters/processes.ts";
import type { QueueReads, QueueStore, StoredJob } from "../adapters/queue-store.ts";
import type { Act } from "../domain/acts.ts";
import type { Reading } from "../domain/awake.ts";
import {
  type Alive,
  isAbandoned,
  isAlive,
  isFree,
  isLeftBehind,
  isWatched,
  PATIENCE,
  type Stranded,
  stepDue,
} from "../domain/end-of-place.ts";
import { type ProcessIdentity, Roster } from "../domain/processes.ts";
import { merged, type StopState } from "../domain/stop-record.ts";
import { sweptRecordOf } from "./stop-record.ts";
import { blocking } from "./while-busy.ts";

/** What a job whose watchers are gone holds: members, none, or it could not be read (which holds as much). */
export type Holding = "holds" | "empty" | "unread";

/** For each job that nobody watches and whose processes a sweep has to read, what it holds. */
export type Held = ReadonlyMap<number, Holding>;

/** Whether more than its command may be held: it has a container, or a stop was written down for it. */
function isTracked({ job, alive }: Followed): boolean {
  return job.container !== null || alive.stop !== undefined;
}

/** The one look of a sweep at each job that nobody watches, kept in its roster. */
function holdingsOf(jobs: Followed[], members: typeof membersOf, now: Reading): Held {
  const held = new Map<number, Holding>();
  for (const one of jobs) {
    const { job, alive, roster } = one;
    if (isWatched(job, alive, now)) continue;
    if (!isTracked(one) && !isLeftBehind(job, alive, now)) continue;
    try {
      const found = job.container
        ? members(job.container, job, roster)
        : heldOfCommand(job.command, roster);
      held.set(job.id, found.length > 0 ? "holds" : "empty");
    } catch (error) {
      if (!(error instanceof NoAnswer)) throw error;
      // Not told is not "none": its place is held, and asked again at the next sweep.
      held.set(job.id, "unread");
    }
  }
  return held;
}

/** How a sweep reads and signals the system. */
export interface Sweeping {
  members: typeof membersOf;
  step: typeof stepJob;
}

const SYSTEM: Sweeping = { members: membersOf, step: stepJob };

/**
 * What a sweep does outside of the transaction that decides, since it takes milliseconds: it reads what the jobs
 * nobody watches hold, and takes the abandoned ones (`isAbandoned`) one step further in their stop. The only case
 * where a process stops something that is not its own child. Such a stop is made of the looks of many sweeps, each
 * perhaps another process. No sweeper waits: TERM now, by one of them, then KILL at each later sweep once the grace
 * passed.
 */
export function settle(
  store: QueueStore,
  act: Act,
  { members, step }: Sweeping = SYSTEM,
  at: Clock = clock,
): Held {
  const jobs = blocking(act, (attempt) => store.writeAct(attempt, () => followed(store)));
  const now = at.now();
  const held = holdingsOf(jobs, members, now);
  for (const { one } of judged(jobs, held, now).filter(({ abandoned }) => abandoned)) {
    if (!hasWork(one, at.now())) continue;
    const send = blocking(act, (attempt) =>
      store.writeAct(attempt, () => written(store, one, step, at)),
    );
    send();
  }
  return held;
}

/** Whether a sweep has something to do for an abandoned job: a step that is due, or a find its row lacks. */
function hasWork({ alive: { stop }, roster }: Followed, now: Reading): boolean {
  return (
    stop === undefined ||
    stepDue(stop, now, PATIENCE.grace) !== undefined ||
    merged(stop, { ...stop, found: roster.found() }) !== undefined
  );
}

/**
 * The one look a sweep signals from, made with the queue held: what starts while the sweep waits for it is seen, and
 * what is due is read from the row, which another sweep may have written meanwhile. The written row is the claim of
 * the step, so the send it gives is for after the commit: nothing is signalled that is not committed first.
 */
function written(
  store: QueueStore,
  { job, roster }: Followed,
  step: Sweeping["step"],
  at: Clock,
): () => void {
  if (!store.hasJob(job.id)) return () => {};
  const before = store.stop(job.id);
  const all = new Roster([...(before?.found ?? []), ...roster.found()]);
  return step(job.container, job.command, all, {
    record: sweptRecordOf(store, job.id),
    before,
    step: stepDue(before, at.now(), PATIENCE.grace),
    at,
  });
}

interface Followed {
  job: StoredJob;
  /** With its stop as its row holds it, when one is written down. */
  alive: Alive & { stop: StopState | undefined };
  /** What its stop found and still lives: a look of the job goes on from there. */
  roster: Roster;
}

/**
 * Each job with what the rules of a sweep say of it at a reading: the one place where `isFree`, `isLeftBehind` and
 * `isAbandoned` are applied, for the sweep and for who only looks.
 */
function judged(jobs: Followed[], held: Held, now: Reading) {
  return jobs.map((one) => {
    const { job, alive, roster } = one;
    // What was read is older than what is stored now: another sweep may have begun the stop in between, and what
    // it found and still lives is held, whatever the reading missed. So is a guard that watches no more, which the
    // look that read its container found.
    const unread = held.get(job.id) === "unread";
    const holds = held.get(job.id) !== "empty" || roster.found().length > 0;
    const seen = { ...alive, members: isTracked(one) ? holds : undefined, unread };
    return {
      one,
      job,
      alive: isAlive(seen),
      free: isFree(job, seen, now),
      leftBehind: isLeftBehind(job, seen, now),
      abandoned: isAbandoned(job, seen, now),
      unread,
    };
  });
}

/** The jobs whose place has ended, by id, at a reading. Reads only. */
export function endedAt(store: QueueReads, held: Held = new Map(), now = clock.now()): Set<number> {
  return placesIn(followed(store), held, now).ended;
}

/**
 * The same, for who looks and does not sweep: the jobs nobody watches are read here, in the same reading
 * as the jobs, since a screen that decides nothing has nobody else to read them.
 */
export function placesSeen(
  store: QueueReads,
  members: typeof membersOf = membersOf,
  now = clock.now(),
): Places {
  const jobs = followed(store);
  return placesIn(jobs, holdingsOf(jobs, members, now), now);
}

/**
 * What a look at the jobs finds, by id. `ended`: the place is free (admission does not count the job). `alive`:
 * something of the job lives, so a view shows it, counted or not. `stranded`: the one word for a job nobody watches.
 */
type Places = { ended: Set<number>; alive: Set<number>; stranded: Map<number, Stranded> };

function placesIn(followed: Followed[], held: Held, now: Reading): Places {
  const jobs = judged(followed, held, now);
  const idsWhere = (test: (one: (typeof jobs)[number]) => boolean) =>
    new Set(jobs.filter(test).map(({ job }) => job.id));
  return {
    ended: idsWhere((one) => one.free),
    alive: idsWhere((one) => one.alive),
    stranded: new Map(
      jobs.flatMap(({ job, leftBehind, abandoned, unread }): [number, Stranded][] =>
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

/** Frees the places that have ended, in the transaction that gives them to others. */
export function freePlaces(store: QueueStore, held: Held = new Map(), at: Clock = clock): void {
  for (const id of endedAt(store, held, at.now())) store.remove(id);
  store.forgetOrphanContainers();
}

/**
 * Every job, and what lives of it. A pid may already be another process. What a job holds is told by
 * `judged`, from what was read: before that, it holds.
 */
function followed(store: QueueReads): Followed[] {
  const jobs = store.jobs();
  const stops = store.stops();
  const born = startTimes(
    [...jobs, ...jobs.flatMap(({ command }) => command ?? []), ...foundBy(stops)].map(
      ({ pid }) => pid,
    ),
  );
  const lives = (one: ProcessIdentity) => born.get(one.pid) === one.born;
  return jobs.map((job) => {
    const stop = stops.get(job.id);
    return {
      job,
      alive: {
        wrapper: lives(job),
        command: job.command !== null && lives(job.command),
        contained: job.container !== null,
        stop,
      },
      roster: new Roster(stop?.found.filter(lives)),
    };
  });
}

const foundBy = (stops: ReadonlyMap<number, StopState>) =>
  [...stops.values()].flatMap(({ found }) => found);
