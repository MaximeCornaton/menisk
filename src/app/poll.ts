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
import { laneOf, type Machine, type Pressure } from "../domain/queue.ts";
import { aliveOf, type Followed, followed, freePlaces, type Held, sweep } from "./end-places.ts";
import { jobsOf, lookAtQueue, type QueueLook } from "./queue-look.ts";
import { weigh } from "./queue-state.ts";
import type { Arrival } from "./wait-for-turn.ts";
import { blocking } from "./while-busy.ts";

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

export interface Inside {
  outcome: "inside";
  capacity: Capacity;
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

/** The look at the queue for one job, inside an act: what `decide` reads, and what a kept pass weighs. */
interface Taken {
  look: QueueLook;
  asker: Asker;
  keptWeight: number | undefined;
}

/**
 * One poll. It looks first, under a shared lock, and decides: nothing to change is the end of it, with no exclusive
 * lock. Else the act looks again under the exclusive one, decides again and applies: the look is never a decision,
 * only a reason to ask. The sweep and the look share one snapshot.
 */
export async function poll(act: Act, asking: Asking): Promise<Polled> {
  const { store, read } = asking;
  const { capacity } = read();
  const taken = blocking(act, (attempt) =>
    store.readAct(attempt, () => take(asking, asking.id, capacity)),
  );
  const { jobs, held } = await sweep(store, act, jobsOf(taken.look.state), taken.look.stops);
  const machine = read();
  const seen = judge(taken.look, taken.asker, jobs, held, machine);
  if (changesNothing(seen.changes)) return told(asking, taken, seen, machine);
  return blocking(act, (attempt) => store.writeAct(attempt, () => actOn(asking, held, machine)));
}

/** The act of a poll, under the exclusive lock. A job that enters takes its row and asks again, in the same act. */
function actOn(asking: Asking, held: Held, machine: Machine): Polled {
  const ask = (id: number | undefined) => {
    const taken = take(asking, id, machine.capacity);
    const verdict = decideAndApply(asking.store, taken.look, taken.asker, held, machine);
    return { taken, verdict };
  };
  let { taken, verdict } = ask(asking.id);
  if (verdict.changes.enters) ({ taken, verdict } = ask(enter(asking)));
  return told(asking, taken, verdict, machine);
}

/**
 * Judges a look at the queue and writes what that changes, inside an act: what is read there is true until what is
 * written is committed, so nobody passes a head whose patience is not written down.
 */
export function decideAndApply(
  store: QueueStore,
  look: QueueLook,
  asker: Asker,
  held: Held,
  machine: Machine,
): Verdict {
  const jobs = followed(jobsOf(look.state), look.stops);
  const verdict = judge(look, asker, jobs, held, machine);
  apply(store, verdict.changes, look.now);
  return verdict;
}

/**
 * Reads what the decision needs. A job whose row does not wait arrives: its row may have been deleted, alone or with
 * the whole database.
 */
function take(asking: Asking, id: number | undefined, capacity: Capacity): Taken {
  const { store, arrival, key } = asking;
  const look = lookAtQueue(store, capacity);
  if (id !== undefined && look.state.waiting.some((job) => job.id === id))
    return { look, asker: { kind: "waiting", id }, keptWeight: undefined };
  const content = arrival.fresh ? null : key;
  const passed = content !== null && store.hasPassed(content, look.now.wall);
  return {
    look,
    asker: { kind: "arriving", parent: arrival.parent, content, passed },
    keptWeight: passed ? weightAtEntry(asking) : undefined,
  };
}

function judge(
  look: QueueLook,
  asker: Asker,
  jobs: Followed[],
  held: Held,
  machine: Machine,
): Verdict {
  const { waiting, running, refusals } = look.state;
  const alive = aliveOf(jobs, held);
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

function told(asking: Asking, taken: Taken, { told }: Verdict, machine: Machine): Polled {
  const { capacity, pressure } = machine;
  switch (told.outcome) {
    case "started": {
      const { id, lane, cost } = told.start;
      return { outcome: "started", id, capacity, lane, cost, started: taken.look.now, pressure };
    }
    case "inside":
      return { outcome: "inside", capacity };
    case "passed":
      return { outcome: "passed", kept: keptPass(asking, taken, capacity) };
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
  { look, keptWeight }: Taken,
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
