import type { Sensed } from "../adapters/machine.ts";
import type { Act } from "../domain/acts.ts";
import { elapsedHere, type Reading, spanBetween } from "../domain/awake.ts";
import {
  type Asker,
  type Changes,
  changesNothing,
  decide,
  type Place,
  type Verdict,
  vacantSince,
} from "../domain/decide.ts";
import type { Estimate } from "../domain/estimate.ts";
import type { Limits } from "../domain/machine.ts";
import { present } from "../domain/present.ts";
import { rowOf } from "../domain/processes.ts";
import type { Pressure } from "../domain/queue.ts";
import type { Remembered, StoredQueue } from "../domain/stored-queue.ts";
import type { Arrival } from "./arrival.ts";
import type { Inside } from "./beside.ts";
import { freePlaces } from "./end-places.ts";
import { runLives } from "./job-mark.ts";
import { type Judged, type Looked, type LookStore, lookThenAct } from "./look-then-act.ts";
import type { QueueLook } from "./queue-look.ts";
import { weigh } from "./queue-state.ts";

/** What of the queue a poll takes. */
export type PollStore = LookStore & Pick<StoredQueue, "turns" | "passes">;

/** What one poll is asked with: the job that asks, and the ports of its process. */
interface Asking {
  store: PollStore;
  arrival: Arrival;
  /** The key of the files it is about. */
  key: string | null;
  read: () => Sensed;
  /** The words for a place, in the units of whoever reads them. */
  describe: (place: Place) => string;
  /** As the last poll of this job gave it, when it was queued (`vacantSince`). */
  vacantSince?: Reading | undefined;
}

export interface Started {
  outcome: "started";
  id: number;
  limits: Limits;
  cost: number;
  started: Reading;
  /** The pressure of the machine that let it start. */
  pressure: Pressure;
}

/**
 * What a poll finds: a turn, a pass that is not yet confirmed, or why it waits. `queued` waits for its place, and says
 * since when it has seen nothing run, to be handed back at the next poll; `follows` waits for the result of the same
 * check.
 */
export type Polled = Found & {
  /** What the job was booked at, told by the one poll that gives it its row. */
  booked?: Estimate;
};

type Found =
  | Started
  | Inside
  | { outcome: "passed"; kept: Remembered }
  | { outcome: "queued"; reason: string; place: number; vacantSince: Reading | undefined }
  | { outcome: "follows"; reason: string };

/** What a poll reads with its look: who asks, and what a kept pass weighs. */
interface Taken {
  asker: Asker;
  keptWeight: number | undefined;
}

type Polling = Judged<Taken, Verdict>;

/** One poll: the job looks, and acts when there is something to change (`lookThenAct`). */
export function poll(act: Act, asking: Asking): Polled {
  const { store, read } = asking;
  return lookThenAct(act, store, read, {
    take: (look) => take(asking, look),
    judge,
    changes: ({ changes }) => !changesNothing(changes),
    // A job that enters takes its row and asks again, in the same transaction.
    act(judged) {
      const settle = () => {
        const one = judged();
        apply(store, one.verdict.changes, one.look.now);
        return one;
      };
      const one = settle();
      if (!one.verdict.changes.enters) return told(asking, one);
      const booked = enter(asking);
      return { ...told(asking, settle()), booked };
    },
    leave: (judged) => told(asking, judged),
  });
}

/**
 * Reads what the decision needs. A job with no waiting row of its own arrives: it never had one, or it was deleted,
 * alone or with the whole database.
 */
function take(asking: Asking, look: QueueLook): Taken {
  const { store, arrival, key } = asking;
  const own = rowOf(look.state.waiting, arrival.job);
  if (own) {
    const since = asking.vacantSince;
    const vacantFor = since ? elapsedHere(since, look.now) : 0;
    return { asker: { kind: "waiting", id: own.id, vacantFor }, keptWeight: undefined };
  }
  const content = arrival.fresh ? null : key;
  const passed = content !== null && store.passes.hasPassed(content, look.now.wall);
  const parent = { id: arrival.parent.id, runs: runLives(arrival.parent) };
  return {
    asker: { kind: "arriving", parent, content, passed },
    keptWeight: passed ? weightAtEntry(asking).cost : undefined,
  };
}

function judge({ look, taken: { asker }, alive, machine }: Looked<Taken>): Verdict {
  return decide({ ...look.state, asker, alive }, machine, look.now);
}

/** Writes what was decided, and nothing else. */
function apply(store: PollStore, changes: Changes, now: Reading): void {
  freePlaces(store, changes.ended);
  for (const one of changes.refusals.ended) store.turns.endRefusal(one);
  for (const one of changes.refusals.kept) store.turns.keepRefusal(one);
  const { start, served } = changes;
  if (start) store.jobs.start(start.id, start.cost, now);
  for (const { session, at } of served) store.turns.serve(session, at);
}

/** Asked at the one time the weight ends up in the books, with what only its owner knows. */
function weightAtEntry({ store, arrival: { job, givenCost, ofWrapper } }: Asking): Estimate {
  return weigh(store.runs.past(job.task.text), job, { given: givenCost, ofWrapper });
}

/** Gives the arriving job its row. */
function enter(asking: Asking): Estimate {
  const { store, arrival, key } = asking;
  const booked = weightAtEntry(asking);
  store.jobs.add({ ...arrival.job, content: key, weight: booked.cost });
  return booked;
}

function told(asking: Asking, { look, taken, verdict, machine }: Polling): Found {
  const { capacity: limits, pressure } = machine;
  const { told } = verdict;
  switch (told.outcome) {
    case "started": {
      const { id, cost } = told.start;
      return { outcome: "started", id, limits, cost, started: look.now, pressure };
    }
    case "inside":
      return { outcome: "inside", limits };
    case "passed":
      return { outcome: "passed", kept: keptPass(asking, look, taken) };
    case "queued":
      return {
        outcome: "queued",
        reason: asking.describe(told.place),
        place: told.place.place,
        vacantSince: vacantSince(asking.vacantSince, told, look.now),
      };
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
): Remembered {
  const weight = present(keptWeight, "weight of a passed job");
  const waited = spanBetween({ wall: job.queuedAt, awake: job.queuedAwake }, look.now);
  return {
    task: job.task,
    session: job.session,
    class: job.class,
    outcome: "kept",
    waited,
    ran: null,
    peak: null,
    estimate: weight,
    strain: null,
    peakedAwake: null,
    pressureAtStart: null,
    processor: null,
  };
}
