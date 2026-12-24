import { clock } from "../adapters/clock.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import {
  heldOfCommand,
  membersOf,
  startTimes,
  stopMembers,
  stopTree,
} from "../adapters/processes.ts";
import type { QueueReads, QueueStore, StoredJob } from "../adapters/queue-store.ts";
import type { Act, Acts, RecordedName } from "../domain/acts.ts";
import type { Reading } from "../domain/awake.ts";
import {
  type Alive,
  isAbandoned,
  isAlive,
  isEnding,
  isFree,
  isLeftBehind,
  PATIENCE,
  type Stranded,
} from "../domain/end-of-place.ts";
import { type ProcessIdentity, Roster } from "../domain/processes.ts";
import type { StopState } from "../domain/stop-record.ts";
import { stopRecordOf } from "./stop-record.ts";
import { blocking } from "./while-busy.ts";

/** What a job whose watchers are gone holds: members, none, or it could not be read (which holds as much). */
export type Holding = "holds" | "empty" | "unread";

/** For each job that has a container or a stop, and whose watchers are gone, what it holds. */
export type Held = ReadonlyMap<number, Holding>;

/**
 * What a sweep reads outside of the transaction that decides, since it takes milliseconds or seconds:
 * the commands to stop, and what the jobs nobody watches still hold.
 */
export async function settle(store: QueueStore, acts: Acts<RecordedName>, act: Act): Promise<Held> {
  await stopLeftBehind(store, acts, act);
  return watchAbandoned(store, act);
}

/**
 * Stops the commands that a `menisk run` killed outright left behind, once their limit has passed.
 * The only case where a process stops something that is not its own child. It takes seconds, so it
 * comes before the transaction that decides, never inside. A job with a container is not one of them. What it
 * finds is written down as it goes, so that a sweep goes on with a stop whose maker died.
 */
export async function stopLeftBehind(
  store: QueueStore,
  acts: Acts<RecordedName>,
  act: Act,
  { grace } = PATIENCE,
): Promise<void> {
  const jobs = blocking(act, (attempt) => store.writeAct(attempt, () => followed(store)));
  const left = judged(jobs, new Map(), clock.now()).filter(({ leftBehind }) => leftBehind);
  await Promise.all(
    left.map(
      ({ job }) => job.command && stopTree(job.command, grace, stopRecordOf(store, acts, job.id)),
    ),
  );
}

/** The one look of a sweep at each job that nobody watches, kept in its roster. */
function holdingsOf(jobs: Followed[], members: typeof membersOf): Held {
  const held = new Map<number, Holding>();
  for (const { job, alive, stop, roster } of jobs) {
    if (alive.wrapper || (alive.contained && alive.command) || (!job.container && !stop)) continue;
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

/**
 * Reads what the jobs that nobody watches hold, and stops the abandoned ones (`isAbandoned`). Such a stop is made of
 * the looks of many sweeps, each perhaps another process: what each finds is written down with the step it claims,
 * before the signal, and the signal reaches what was written.
 */
export function watchAbandoned(
  store: QueueStore,
  act: Act,
  members: typeof membersOf = membersOf,
  stop: typeof stopMembers = stopMembers,
  { grace } = PATIENCE,
): Held {
  const jobs = blocking(act, (attempt) => store.writeAct(attempt, () => followed(store)));
  const held = holdingsOf(jobs, members);
  const now = clock.now();
  for (const { job, roster } of judged(jobs, held, now).filter(({ abandoned }) => abandoned)) {
    // No sweeper waits: TERM now, by one of them, then KILL at each later sweep once the grace passed.
    const claim = blocking(act, (attempt) =>
      store.writeAct(attempt, () => store.claimStop(job.id, roster.found(), now, grace)),
    );
    if (claim) stop(job.container, job, claim.step === "kill", claim.claimed);
  }
  return held;
}

interface Followed {
  job: StoredJob;
  alive: Alive;
  /** Its stop, when one was written down. */
  stop: StopState | undefined;
  /** What that stop found and still lives: a look of the job goes on from there. */
  roster: Roster;
}

/**
 * Each job with what the rules of a sweep say of it at a reading: the one place where `isFree`, `isLeftBehind` and
 * `isAbandoned` are applied, for the sweep and for who only looks. An abandoned job is one whose members
 * were read: one that could not be read is never judged.
 */
function judged(jobs: Followed[], held: Held, now: Reading) {
  return jobs.map(({ job, alive, stop, roster }) => {
    // What was read is older than what is stored now: another sweep may have begun the stop in between, and what
    // it found and still lives is held, whatever the reading missed.
    const unread = held.get(job.id) === "unread";
    const holds = held.get(job.id) !== "empty" || roster.found().length > 0;
    const seen = {
      ...alive,
      members: job.container || stop ? holds : undefined,
      ending: stop && isEnding(stop, now, unread),
    };
    return {
      job,
      roster,
      alive: isAlive(seen),
      free: isFree(job, seen, now),
      leftBehind: isLeftBehind(job, seen, now),
      abandoned: held.get(job.id) === "holds" && isAbandoned(job, seen, now),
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
  return placesIn(jobs, holdingsOf(jobs, members), now);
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
          : abandoned
            ? [[job.id, "abandoned"]]
            : unread
              ? [[job.id, "cannot be read"]]
              : [],
      ),
    ),
  };
}

/** Frees the places that have ended, in the transaction that gives them to others. */
export function freePlaces(store: QueueStore, held: Held = new Map()): void {
  for (const id of endedAt(store, held)) store.remove(id);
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
      },
      stop,
      roster: new Roster(stop?.found.filter(lives)),
    };
  });
}

const foundBy = (stops: ReadonlyMap<number, StopState>) =>
  [...stops.values()].flatMap(({ found }) => found);
