import { Unsupported } from "../adapters/no-answer.ts";
import type { QueueStore } from "../adapters/queue-store.ts";
import type { Act } from "../domain/acts.ts";
import type { Alive } from "../domain/end-of-place.ts";
import type { Machine } from "../domain/queue.ts";
import { aliveOf, type Followed, followed, type Held, type Sweeping, sweep } from "./end-places.ts";
import { jobsOf, lookAtQueue, type QueueLook } from "./queue-look.ts";
import { blocking } from "./while-busy.ts";

/** What a question is judged on: a look, what was read with it, what lives of its jobs, and the machine. */
export interface Looked<T> {
  look: QueueLook;
  taken: T;
  alive: ReadonlyMap<number, Alive>;
  machine: Machine;
}

export interface Judged<T, V> extends Looked<T> {
  verdict: V;
}

/** What one asker of the queue reads, judges, writes and says: `lookThenAct` owns when. */
export interface Question<T, V, R> {
  /** Inside an act: what is read with the look, of the same moment. */
  take(look: QueueLook): T;
  judge(looked: Looked<T>): V;
  /** Whether what was judged writes anything. */
  changes(verdict: V): boolean;
  /** Under the exclusive lock, in one transaction: `judged` looks and judges anew at each call. */
  act(judged: () => Judged<T, V>): R;
  /** Nothing to change: no transaction. */
  leave(judged: Judged<T, V>): R;
  /**
   * Set by a question that only tells what it would write: a database that cannot be written (a full disk) then
   * gets it `leave` on the look, not the failure.
   */
  leavesUnwritable?: true;
}

/**
 * Looks at the queue under a shared lock, sweeps, and judges. It asks for the exclusive lock only when there is
 * something to change: the judgement writes, or the sweep left the look out of date. The act looks
 * again and judges again: the first look is never a decision, only a reason to ask.
 */
export async function lookThenAct<T, V, R>(
  act: Act,
  store: QueueStore,
  read: () => Machine,
  question: Question<T, V, R>,
  sweeping?: Sweeping,
): Promise<R> {
  const { capacity } = read();
  const first = blocking(act, (attempt) =>
    store.readAct(attempt, () => {
      const look = lookAtQueue(store, capacity);
      return { look, taken: question.take(look) };
    }),
  );
  const jobs = jobsOf(first.look.state);
  const swept = await sweep(store, act, jobs, first.look.stops, sweeping);
  const machine = read();
  const judge = (one: typeof first, found: readonly Followed[], held: Held): Judged<T, V> => {
    const looked = { ...one, alive: aliveOf(found, held), machine };
    return { ...looked, verdict: question.judge(looked) };
  };
  const looked = () => judge(first, swept.jobs, swept.held);
  if (!swept.outdated) {
    const seen = looked();
    if (!question.changes(seen.verdict)) return question.leave(seen);
  }
  try {
    return blocking(act, (attempt) =>
      store.writeAct(attempt, () =>
        question.act(() => {
          const look = lookAtQueue(store, machine.capacity);
          const found = followed(jobsOf(look.state), look.stops);
          return judge({ look, taken: question.take(look) }, found, swept.held);
        }),
      ),
    );
  } catch (error) {
    if (!question.leavesUnwritable || !(error instanceof Unsupported)) throw error;
    return question.leave(looked());
  }
}
