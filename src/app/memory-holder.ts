import { readPressure } from "../adapters/machine.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { leavingPrograms, memoryOfThese, residents } from "../adapters/processes.ts";
import { type Holder, holderOf } from "../domain/holder.ts";
import { followed, pidsHeld } from "./end-places.ts";
import type { QueueRows, ReadView } from "./queue-status.ts";

/** A view of the queue, with who holds the memory when somebody does. */
export type WithHolder<V> = V & { holder?: Holder };

/**
 * The one door to "who holds the memory". Under pressure only, else no other process is measured, the processes are
 * listed and then `read` reads the queue: a job that starts meanwhile is known as ours, and one that ends is dropped
 * at the exact reading. Nobody is named where the processes or the memory of a job cannot be told, and what a row read
 * here is known to hold is never called an outsider.
 */
export function lookForHolder<V extends ReadView>(read: () => V): WithHolder<V> {
  const listed = answered(() => (readPressure() === "normal" ? undefined : residents()));
  const view = read();
  const { status, rows, held } = view;
  if (!listed || status.pressure === "normal" || !held.complete) return view;
  const holder = answered(() => holderOf(listed, familyOf(rows), held.gb, memoryOfThese));
  return holder ? { ...view, holder } : view;
}

/** Undefined when the system does not answer. */
function answered<T>(look: () => T): T | undefined {
  try {
    return look();
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return undefined;
  }
}

/** The pids of the queue: those of every row, counted or not, and the programs on their way out (they have ended). */
function familyOf({ waiting, running, stops }: QueueRows): Set<number> {
  const jobs = followed(running, stops);
  const own = [...jobs, ...followed(waiting, stops)].flatMap(({ job, alive }) => [
    ...(alive.wrapper ? [job.pid] : []),
    ...(alive.command && job.command ? [job.command.pid] : []),
  ]);
  const leaving = leavingPrograms().map(({ pid }) => pid);
  return new Set([...jobs.flatMap((one) => pidsHeld(one)), ...own, ...leaving]);
}
