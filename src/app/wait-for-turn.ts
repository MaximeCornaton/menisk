import { clock } from "../adapters/clock.ts";
import { readMachine } from "../adapters/machine.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import type { JobFacts, QueueStore, Remembered } from "../adapters/queue-store.ts";
import { within } from "../adapters/within.ts";
import type { Acts, RecordedName } from "../domain/acts.ts";
import { type Reading, spanBetween } from "../domain/awake.ts";
import { estimate, setAside } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import {
  type Behind,
  isTurnOfSession,
  type Lane,
  laneOf,
  type Machine,
  type Pressure,
  placesIn,
  type Refused,
  type Standing,
  serve,
} from "../domain/queue.ts";
import type { Content, ContentReader } from "./content-reader.ts";
import { freePlaces, settle } from "./end-places.ts";
import { queueState } from "./queue-state.ts";
import { rememberIn } from "./remember.ts";
import { blocking } from "./while-busy.ts";

export const POLL = 2000;
/** Said when the files changed between a pass found for them and the answer. */
export const CHANGED = "the files changed since the pass was found, so it is for other files";
/** What a waiter says when its row is not among the waiting ones, and then asks again, which arrives again. */
const VANISHED = "its place in the queue is gone, trying again";

/** What a job is before it queues: who it is, apart from the files and the instant it entered. */
export type Identity = Omit<JobFacts, "content" | "queuedAt" | "queuedAwake">;

/** The brand of an `Arrival`: only `enterQueue` holds this key, so no other code can make one, by hand or by spread. */
const ENTERED: unique symbol = Symbol("entered");

export interface Arrival {
  readonly [ENTERED]: true;
  /** Its content is the one of the turn, owned by `waitForTurn`, and its weight is decided when it enters. */
  job: Omit<JobFacts, "content">;
  /** GB the caller says it needs (`--cost`), undefined when nothing is said. */
  said: number | undefined;
  /** The files as they were when the job entered the queue, read just before. */
  content: Content | undefined;
  /** The job this one was started by, if any. */
  parent: number | undefined;
  /** Runs even when the same check has passed, or runs now. */
  fresh: boolean;
  /** The files as they are now: read again before a pass answers. */
  readContent: ContentReader;
}

/** What `enterQueue` builds an `Arrival` from. */
export interface Arriving {
  identity: Identity;
  said: number | undefined;
  parent: number | undefined;
  fresh: boolean;
  readContent: ContentReader;
}

/**
 * Factory of the `Arrival`, the only place one is made. It reads the files first and takes the instant of entry
 * after, so `queued` stays the time in the queue and not the time of the read, and `content` is always what
 * `readContent` answered at that moment: the two cannot disagree. The clock is a port, for a test to place the entry.
 */
export async function enterQueue(
  arriving: Arriving,
  now: () => Reading = () => clock.now(),
): Promise<Arrival> {
  const { identity, said, parent, fresh, readContent } = arriving;
  const content = await readContent();
  const queued = now();
  const job = { ...identity, queuedAt: queued.wall, queuedAwake: queued.awake };
  return { [ENTERED]: true, job, said, content, parent, fresh, readContent };
}

/** Where a job stands in its lane, a job behind naming the head by its place in the lane, which is what a person reads. */
export type Station = Refused | BehindAt;

/** A job behind, with the place of its head in place of the head's id. */
type BehindAt = Omit<Behind, "head"> & { place: number };

/** A figure the caller said and the job does not weigh, with what its runs measured. */
export interface Overruled {
  said: number;
  measured: number;
}

/** Where a job that waits stands: what the person or the agent that asked is told. */
export interface Place {
  /** From 1, in the order its lane serves. */
  place: number;
  /** Jobs waiting in its lane. */
  of: number;
  lane: Lane;
  /** GB it needs. */
  cost: number;
  /** Where it stands in its lane: refused for its own reason, or behind the job that closes the lane. */
  station: Station;
}

export interface Waiting {
  store: QueueStore;
  /** What makes the acts of this process: a poll, the pass that is kept. */
  acts: Acts<RecordedName>;
  /** Settles when this process is asked to stop. */
  stopped: Promise<NodeJS.Signals>;
  say: (text: string) => void;
  /** The words for a place, in the units of whoever reads them. */
  describe: (place: Place) => string;
  /** The words for a `--cost` set aside by what was measured, in the same units. */
  overruled: (overruled: Overruled) => string;
}

interface Started {
  outcome: "started";
  id: number;
  capacity: Capacity;
  lane: Lane;
  cost: number;
  started: Reading;
  /** The pressure of the machine that let it start. */
  pressure: Pressure;
}

interface Inside {
  outcome: "inside";
  capacity: Capacity;
}

/**
 * `inside` runs in the place of its parent, and has none of its own. A turn says which files it is about: the ones
 * the job arrived with, or the ones it read again before a pass answered. It proves and keeps its pass for those.
 * Undefined when they cannot be told.
 */
export type Turn =
  | ((Started | Inside) & { content: Content | undefined })
  | { outcome: "passed"; content: Content }
  | { outcome: "stopped" };

/**
 * `queued` waits for its place, `follows` for the result of the same check, `unanswered` for a
 * machine or a database that answers. `changed` arrives anew, at the next poll, on files that are not the ones the
 * pass was found for. `again` arrives anew at once, for a pass that cannot answer and a job that must run.
 */
type Step =
  | Started
  | Inside
  | { outcome: "confirmed"; kept: Remembered; content: Content }
  | { outcome: "again" }
  | { outcome: "changed"; reason: string }
  | { outcome: "queued"; id: number; reason: string }
  | { outcome: "follows"; reason: string }
  | { outcome: "unanswered"; reason: string };

/** What a job finds at its arrival: a step, or a pass that is not yet confirmed; and what it is told of its weight. */
type Arrived = (Step | { outcome: "passed"; kept: Remembered }) & { overruled?: Overruled };

/** Waits until the job may run, or until its check has passed somewhere else. */
export async function waitForTurn(
  arrival: Arrival,
  waiting: Waiting,
  read: () => Machine = readMachine,
): Promise<Turn> {
  const { store, acts, stopped, say, describe, overruled } = waiting;
  const stopRequest = stopped.then(() => true);
  let id: number | undefined;
  let said: Step["outcome"] | undefined;
  // The files this job is about: the one home of its key, for its row, its pass and its turn.
  let content = arrival.content;
  for (;;) {
    const step = await orUnanswered(async () => {
      const arrived = await acts.run("runPoll", async (act) => {
        const held = await settle(store, act);
        const machine = read();
        return blocking(act, (attempt) =>
          store.writeAct<Arrived>(attempt, () => {
            freePlaces(store, held);
            // Its row may have been deleted, alone or with the whole database: it arrives again.
            if (id === undefined || !store.isWaiting(id))
              return arrive(arrival, content?.key ?? null, store, machine, describe);
            return askForTurn(id, store, machine, describe);
          }),
        );
      });
      if (arrived.overruled) say(overruled(arrived.overruled));
      return arrived.outcome === "passed" ? confirm(arrived.kept) : arrived;
    });
    if (step.outcome === "confirmed") return { outcome: "passed", content: step.content };
    if (step.outcome === "started" || step.outcome === "inside") return { ...step, content };
    if (step.outcome === "again") {
      // A job always answers a stop, whatever it reads again.
      if (await within(0, stopRequest)) return { outcome: "stopped" };
      continue;
    }

    if (step.outcome === "queued") id = step.id;
    if (step.outcome !== said) say(step.reason);
    said = step.outcome;
    // Its place in the queue needs no care: it leaves with this process.
    if (await within(POLL, stopRequest)) return { outcome: "stopped" };
  }

  /**
   * A pass answers for the files as they are now, not as they were when it was found: they may have been edited
   * since, during a wait of minutes or a read of a second. Read again, and answered only if they are the same and
   * the pass is still kept. Otherwise the job arrives again: on other files, told once and after a poll, which a stop
   * ends; or on files that cannot be told, where it runs. Never a pass for files nobody checked.
   */
  async function confirm(kept: Remembered): Promise<Step> {
    const before = content;
    content = await arrival.readContent();
    if (content === undefined) return { outcome: "again" };
    if (content.key !== before?.key) return { outcome: "changed", reason: CHANGED };
    const read = content;
    const { key } = read;
    // The pass that is kept and its history are one act: the history is written only for a pass that answers.
    return acts.run("pass", async (act): Promise<Step> => {
      const stillKept = blocking(act, (attempt) =>
        store.writeAct(attempt, () => store.hasPassed(key, clock.now().wall)),
      );
      if (!stillKept) return { outcome: "again" };
      await rememberIn(act, store, kept, say);
      return { outcome: "confirmed", kept, content: read };
    });
  }
}

async function orUnanswered(ask: () => Promise<Step>): Promise<Step> {
  try {
    return await ask();
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return { outcome: "unanswered", reason: `${error.message}, trying again` };
  }
}

/**
 * The same check on the same content runs once: a pass is read, a run in flight is waited for. A
 * job inside a job waits for nothing, since its parent holds its place until it ends.
 */
function arrive(
  { job: arrived, said, parent, fresh }: Arrival,
  key: string | null,
  store: QueueStore,
  machine: Machine,
  describe: Waiting["describe"],
): Arrived {
  const job = { ...arrived, content: key };
  // The one place a weight is decided: the runs are read once, when the job enters.
  const weigh = () =>
    estimate(store.past(job.task), { class: job.class, cost: job.defaultCost }, said).cost;
  const shared = fresh ? null : key;
  const now = clock.now();
  if (shared !== null && store.hasPassed(shared, now.wall)) {
    const weight = weigh();
    const waited = spanBetween({ wall: job.queuedAt, awake: job.queuedAwake }, now);
    const kept: Remembered = {
      task: job.task,
      session: job.session,
      class: job.class,
      lane: laneOf(weight, machine.capacity),
      outcome: "kept",
      waited,
      ran: null,
      peak: null,
      estimate: weight,
      strain: null,
      pressureAtStart: null,
    };
    return { outcome: "passed", kept };
  }
  if (store.running().some((other) => other.id === parent)) {
    return { outcome: "inside", capacity: machine.capacity };
  }
  const same = shared !== null && store.jobs().find((other) => other.content === shared);
  if (same) {
    const reason = `the same check is already in the queue for this content (pid ${same.pid}), waiting for its result`;
    return { outcome: "follows", reason };
  }
  const weight = weigh();
  const step = askForTurn(store.add({ ...job, weight }), store, machine, describe);
  return setAside(said, weight) ? { ...step, overruled: { said, measured: weight } } : step;
}

function askForTurn(
  id: number,
  store: QueueStore,
  machine: Machine,
  describe: Waiting["describe"],
): Step {
  const now = clock.now();
  const { waiting, running } = queueState(store, machine.capacity, now);
  const { starting, standings, heads } = serve(waiting, running, machine);
  // Before this job starts: no job passes a head whose patience has not begun.
  for (const head of heads) {
    if (head.refusedFor === null) store.headed(head.lane, head.session, now);
  }
  const turn = starting.find((job) => job.id === id);
  if (turn) {
    store.start(id, turn.cost, now);
    if (isTurnOfSession(turn, waiting)) store.serve(turn.lane, turn.session, now.wall);
    return {
      outcome: "started",
      id,
      capacity: machine.capacity,
      lane: turn.lane,
      cost: turn.cost,
      started: now,
      pressure: machine.pressure,
    };
  }
  const standing = standings.get(id);
  const mine = waiting.find((job) => job.id === id);
  // Its row, and the row of its head, were read as waiting by this very transaction: these are guards, not events.
  if (!standing || !mine) return { outcome: "unanswered", reason: VANISHED };
  const places = new Map(placesIn(waiting, mine.lane).map(({ job, place }) => [job.id, place]));
  const place = places.get(id);
  const station = stationOf(standing, places);
  if (place === undefined || !station) return { outcome: "unanswered", reason: VANISHED };
  const reason = describe({ place, of: places.size, lane: mine.lane, cost: mine.cost, station });
  return { outcome: "queued", id, reason };
}

/**
 * What a standing says to the one it concerns: the head of a job behind is named by its place in the lane, and a
 * head with no place in it is no station.
 */
function stationOf(standing: Standing, places: ReadonlyMap<number, number>): Station | undefined {
  if (standing.kind === "refused") return standing;
  const { head, ...rest } = standing;
  const place = places.get(head);
  return place === undefined ? undefined : { ...rest, place };
}
