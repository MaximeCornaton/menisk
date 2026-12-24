import type { QueueStore, Remembered } from "../adapters/queue-store.ts";
import type { Act } from "../domain/acts.ts";
import { type Reading, spanBetween } from "../domain/awake.ts";
import {
  type Asker,
  type Changes,
  changesNothing,
  decide,
  type Place,
  type Verdict,
} from "../domain/decide.ts";
import type { Capacity } from "../domain/machine.ts";
import { present } from "../domain/present.ts";
import { sameProcess } from "../domain/processes.ts";
import { laneOf, type Machine, type Pressure } from "../domain/queue.ts";
import type { Arrival } from "./arrival.ts";
import type { Inside } from "./beside.ts";
import { freePlaces } from "./end-places.ts";
import { runLives } from "./job-mark.ts";
import { type Judged, type Looked, lookThenAct } from "./look-then-act.ts";
import type { QueueLook } from "./queue-look.ts";
import { weigh } from "./queue-state.ts";

/** What one poll is asked with: the job that asks, and the ports of its process. */
export interface Asking {
  store: QueueStore;
  arrival: Arrival;
  /** Its row, undefined until it has one. */
  id: number | undefined;
  /** The key of the files it is about. */
  key: string | null;
  read: () => Machine;
  /** The words for a place, in the units of whoever reads them. */
  describe: (place: Place) => string;
}

export interface Started {
  outcome: "started";
  id: number;
  capacity: Capacity;
  lane: Place["lane"];
  cost: number;
  started: Reading;
  /** The pressure of the machine that let it start. */
  pressure: Pressure;
}

/**
 * What a poll finds: a turn, a pass that is not yet confirmed, or why it waits. `queued` waits for its place,
 * `follows` for the result of the same check.
 */
export type Polled =
  | Started
  | Inside
  | { outcome: "passed"; kept: Remembered }
  | { outcome: "queued"; id: number; reason: string }
  | { outcome: "follows"; reason: string };

/** What a poll reads with its look: who asks, and what a kept pass weighs. */
interface Taken {
  asker: Asker;
  keptWeight: number | undefined;
}

type Polling = Judged<Taken, Verdict>;

/** One poll: the job looks, and acts when there is something to change (`lookThenAct`). */
export function poll(act: Act, asking: Asking): Promise<Polled> {
  const { store, read } = asking;
  let { id } = asking;
  return lookThenAct(act, store, read, {
    take: (look) => take(asking, id, look),
    judge,
    changes: ({ changes }) => !changesNothing(changes),
    // A job that enters takes its row and asks again, in the same transaction.
    act(judged) {
      const settle = () => {
        const one = judged();
        apply(store, one.verdict.changes, one.look.now);
        return one;
      };
      let one = settle();
      if (one.verdict.changes.enters) {
        id = enter(asking);
        one = settle();
      }
      return told(asking, one);
    },
    leave: (judged) => told(asking, judged),
  });
}

/**
 * Reads what the decision needs. A job whose row does not wait arrives: its row may have been deleted, alone or with
 * the whole database.
 */
function take(asking: Asking, id: number | undefined, look: QueueLook): Taken {
  const { store, arrival, key } = asking;
  // Its row by its identity too: a queue file restored from a copy gives its ids again.
  const own = look.state.waiting.find((job) => job.id === id);
  if (id !== undefined && own && sameProcess(own, arrival.job))
    return { asker: { kind: "waiting", id }, keptWeight: undefined };
  const content = arrival.fresh ? null : key;
  const passed = content !== null && store.hasPassed(content, look.now.wall);
  const parent = { id: arrival.parent.id, runs: runLives(arrival.parent) };
  return {
    asker: { kind: "arriving", parent, content, passed },
    keptWeight: passed ? weightAtEntry(asking) : undefined,
  };
}

function judge({ look, taken: { asker }, alive, machine }: Looked<Taken>): Verdict {
  const { waiting, running, refusals } = look.state;
  return decide({ asker, waiting, running, refusals, alive }, machine, look.now);
}

/** Writes what was decided, and nothing else. */
function apply(store: QueueStore, changes: Changes, now: Reading): void {
  if (changesNothing(changes)) return;
  freePlaces(store, changes.ended);
  for (const one of changes.refusals.ended) store.endRefusal(one);
  for (const one of changes.refusals.kept) store.keepRefusal(one);
  const { start } = changes;
  if (!start) return;
  store.start(start.id, start.cost, now);
  if (start.takesTurn) store.serve(start.lane, start.session, now.wall);
}

/** Asked at the one time the weight ends up in the books, with what only its owner knows. */
function weightAtEntry({ store, arrival: { job, givenCost, ofWrapper } }: Asking): number {
  return weigh(store.past(job.task.text), job, { given: givenCost, ofWrapper });
}

/** Gives the arriving job its row. */
function enter(asking: Asking): number {
  const { store, arrival, key } = asking;
  return store.add({ ...arrival.job, content: key, weight: weightAtEntry(asking) });
}

function told(asking: Asking, { look, taken, verdict, machine }: Polling): Polled {
  const { capacity, pressure } = machine;
  const { told } = verdict;
  switch (told.outcome) {
    case "started": {
      const { id, lane, cost } = told.start;
      return { outcome: "started", id, capacity, lane, cost, started: look.now, pressure };
    }
    case "inside":
      return { outcome: "inside", capacity };
    case "passed":
      return { outcome: "passed", kept: keptPass(asking, look, taken, capacity) };
    case "queued":
      return { outcome: "queued", id: told.id, reason: asking.describe(told.place) };
    case "follows": {
      const reason = `the same check is already in the queue for this content (pid ${told.pid}), waiting for its result`;
      return { outcome: "follows", reason };
    }
    case "enters":
      throw new Error("a job that enters asks again before it is told");
  }
}

/** What the history keeps of a job that a pass answers. */
function keptPass(
  { arrival: { job } }: Asking,
  look: QueueLook,
  { keptWeight }: Taken,
  capacity: Capacity,
): Remembered {
  const weight = present(keptWeight, "weight of a passed job");
  const waited = spanBetween({ wall: job.queuedAt, awake: job.queuedAwake }, look.now);
  return {
    task: job.task,
    session: job.session,
    class: job.class,
    lane: laneOf(weight, capacity),
    outcome: "kept",
    waited,
    ran: null,
    peak: null,
    estimate: weight,
    strain: null,
    pressureAtStart: null,
  };
}
