import { NoAnswer } from "../adapters/no-answer.ts";
import type { QueueStore } from "../adapters/queue-store.ts";
import type { ProcessIdentity } from "../domain/processes.ts";

const named = ({ pid, born }: ProcessIdentity) => `${pid}:${born}`;

/**
 * What a `menisk run` keeps in the queue of its job: the processes of the command, by pid and start. Written
 * only when one is new (a process that has ended needs no forgetting: it can never hold a place again), so
 * the cost follows the processes the command creates, not the time it runs.
 */
export function treeRecorder(
  store: QueueStore,
  id: number,
): (tree: readonly ProcessIdentity[]) => void {
  let known = new Set<string>();
  return (tree) => {
    if (tree.every((one) => known.has(named(one)))) return;
    try {
      store.transaction(() => store.holdTree(id, tree));
      known = new Set(tree.map(named));
    } catch (error) {
      // The queue is busy, or its file was deleted: the next look writes it again.
      if (!(error instanceof NoAnswer)) throw error;
    }
  };
}
