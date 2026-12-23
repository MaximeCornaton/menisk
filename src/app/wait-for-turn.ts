import { clock } from "../adapters/clock.ts";
import { readMachine } from "../adapters/machine.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import type { NewJob, QueueStore, Remembered } from "../adapters/queue-store.ts";
import { within } from "../adapters/within.ts";
import { type Reading, spanBetween } from "../domain/awake.ts";
import type { Capacity } from "../domain/machine.ts";
import {
  type Behind,
  type Head,
  isTurnOfSession,
  type Lane,
  type Machine,
  placesIn,
  type Standing,
  serve,
} from "../domain/queue.ts";
import { freePlaces, settle } from "./end-places.ts";
import { expectedOf, queueState } from "./queue-state.ts";
import { remember } from "./remember.ts";

const POLL = 2000;
/** What a waiter says when its row is not among the waiting ones, and then asks again, which arrives again. */
const VANISHED = "its place in the queue is gone, trying again";

export interface Arrival {
  job: NewJob;
  /** The job this one was started by, if any. */
  parent: number | undefined;
  /** Runs even when the same check has passed, or runs now. */
  fresh: boolean;
}

/** Where a job stands in its lane, a job behind naming the head by its place in the lane, which is what a person reads. */
export type Station = Head | BehindAt;

/** A job behind, with the place of its head in place of the head's id. */
type BehindAt = Omit<Behind, "head"> & { place: number };

/** Where a job that waits stands: what the person or the agent that asked is told. */
export interface Place {
  /** From 1, in the order its lane serves. */
  place: number;
  /** Jobs waiting in its lane. */
  of: number;
  lane: Lane;
  /** GB it needs. */
  cost: number;
  /** Where it stands in its lane: the first job `serve` leaves in it, or behind that one. */
  station: Station;
}

export interface Waiting {
  store: QueueStore;
  /** Settles when this process is asked to stop. */
  stopped: Promise<NodeJS.Signals>;
  say: (text: string) => void;
  /** The words for a place, in the units of whoever reads them. */
  describe: (place: Place) => string;
}

/** `inside` runs in the place of its parent, and has none of its own. */
export type Turn =
  | {
      outcome: "started";
      id: number;
      capacity: Capacity;
      lane: Lane;
      cost: number;
      started: Reading;
    }
  | { outcome: "inside"; capacity: Capacity }
  | { outcome: "passed" }
  | { outcome: "stopped" };

/**
 * `queued` waits for its place, `follows` for the result of the same check, `unanswered` for a
 * machine or a database that answers.
 */
type Step =
  | Exclude<Turn, { outcome: "passed" }>
  | { outcome: "passed"; kept: Remembered }
  | { outcome: "queued"; id: number; reason: string }
  | { outcome: "follows"; reason: string }
  | { outcome: "unanswered"; reason: string };

/** Waits until the job may run, or until its check has passed somewhere else. */
export async function waitForTurn(
  arrival: Arrival,
  waiting: Waiting,
  read: () => Machine = readMachine,
): Promise<Turn> {
  const { store, stopped, say, describe } = waiting;
  const stopRequest = stopped.then(() => true);
  let id: number | undefined;
  let said: Step["outcome"] | undefined;
  for (;;) {
    const step = await orUnanswered(async () => {
      const held = await settle(store);
      const machine = read();
      return store.transaction(() => {
        freePlaces(store, held);
        // Its row may have been deleted, alone or with the whole database: it arrives again.
        if (id === undefined || !store.isWaiting(id))
          return arrive(arrival, store, machine, describe);
        return askForTurn(id, store, machine, describe);
      });
    });
    if (step.outcome === "passed") {
      remember(store, step.kept, say);
      return { outcome: "passed" };
    }
    if (!("reason" in step)) return step;

    if (step.outcome === "queued") id = step.id;
    if (step.outcome !== said) say(step.reason);
    said = step.outcome;
    // Its place in the queue needs no care: it leaves with this process.
    if (await within(POLL, stopRequest)) return { outcome: "stopped" };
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
  { job, parent, fresh }: Arrival,
  store: QueueStore,
  machine: Machine,
  describe: Waiting["describe"],
): Step {
  const shared = fresh ? null : job.content;
  const now = clock.now();
  if (shared !== null && store.hasPassed(shared, now.wall)) {
    const { cost, lane } = expectedOf(store, job, machine.capacity);
    const waited = spanBetween({ wall: job.queuedAt, awake: job.queuedAwake }, now);
    const kept: Remembered = {
      task: job.task,
      session: job.session,
      class: job.class,
      lane,
      outcome: "kept",
      waited,
      ran: null,
      peak: null,
      estimate: cost,
      strain: null,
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
  return askForTurn(store.add(job), store, machine, describe);
}

function askForTurn(
  id: number,
  store: QueueStore,
  machine: Machine,
  describe: Waiting["describe"],
): Step {
  const { waiting, running } = queueState(store, machine.capacity);
  const { starting, standings } = serve(waiting, running, machine);
  const turn = starting.find((job) => job.id === id);
  if (turn) {
    const started = clock.now();
    store.start(id, turn.cost, started);
    if (isTurnOfSession(turn, waiting)) store.serve(turn.lane, turn.session, started.wall);
    return {
      outcome: "started",
      id,
      capacity: machine.capacity,
      lane: turn.lane,
      cost: turn.cost,
      started,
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
  if (standing.kind === "head") return standing;
  const { head, ...rest } = standing;
  const place = places.get(head);
  return place === undefined ? undefined : { ...rest, place };
}
