import { type ModedMachine, machineOf, type Sensed } from "../adapters/machine.ts";
import type { Act } from "../domain/acts.ts";
import type { Alive } from "../domain/end-of-place.ts";
import { limitsOf } from "../domain/machine.ts";
import type { StoredQueue } from "../domain/stored-queue.ts";
import {
  aliveOf,
  type Followed,
  followed,
  type Held,
  type Sweeping,
  type SweepStore,
  sweep,
} from "./end-places.ts";
import { jobsOf, type LookReads, lookAtQueue, type QueueLook } from "./queue-look.ts";
import { blocking } from "./while-busy.ts";

/** What of the queue a look takes, and its sweep. */
export type LookStore = LookReads & SweepStore & Pick<StoredQueue, "readAct">;

/** What a question is judged on: a look, what was read with it, what lives of its jobs, and the machine under its mode. */
export interface Looked<T> {
  look: QueueLook;
  taken: T;
  alive: ReadonlyMap<number, Alive>;
  machine: ModedMachine;
}

export interface Judged<T, V> extends Looked<T> {
  verdict: V;
}

/** What one asker of the queue reads, judges, writes and says: `lookThenAct` owns when. */
interface Question<T, V, R> {
  /** Inside an act: what is read with the look, of the same moment. */
  take(look: QueueLook): T;
  judge(looked: Looked<T>): V;
  /** Whether what was judged writes anything. */
  changes(verdict: V): boolean;
  /** Under the exclusive lock, in one transaction: `judged` looks and judges anew at each call. */
  act(judged: () => Judged<T, V>): R;
  /** Nothing to change: no transaction. */
  leave(judged: Judged<T, V>): R;
}

/**
 * Looks at the queue under a shared lock, sweeps, and judges. It asks for the exclusive lock only when there is
 * something to change: the judgement writes, or the sweep left the look out of date. The act looks
 * again and judges again: the first look is never a decision, only a reason to ask.
 */
export function lookThenAct<T, V, R>(
  act: Act,
  store: LookStore,
  read: () => Sensed,
  question: Question<T, V, R>,
  sweeping?: Sweeping,
): R {
  const limits = limitsOf(read().hardware);
  const first = blocking(act, (attempt) =>
    store.readAct(attempt, () => {
      const look = lookAtQueue(store, limits);
      return { look, taken: question.take(look) };
    }),
  );
  const jobs = jobsOf(first.look.state);
  const swept = sweep(store, act, jobs, first.look.stops, sweeping);
  const sensed = read();
  const judge = (one: typeof first, found: readonly Followed[], held: Held): Judged<T, V> => {
    const machine = machineOf(sensed, one.look.choice);
    const looked = { ...one, alive: aliveOf(found, held), machine };
    return { ...looked, verdict: question.judge(looked) };
  };
  if (!swept.outdated) {
    const seen = judge(first, swept.jobs, swept.held);
    if (!question.changes(seen.verdict)) return question.leave(seen);
  }
  return blocking(act, (attempt) =>
    store.writeAct(attempt, () =>
      question.act(() => {
        const look = lookAtQueue(store, limitsOf(sensed.hardware));
        const found = followed(jobsOf(look.state), look.stops);
        return judge({ look, taken: question.take(look) }, found, swept.held);
      }),
    ),
  );
}
