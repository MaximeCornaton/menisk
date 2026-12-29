import { readPressure } from "../adapters/machine.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import { leavingPrograms, memoryOf, residents } from "../adapters/processes.ts";
import { type Holder, holderOf } from "../domain/holder.ts";
import type { JobMemory } from "../domain/memory.ts";
import type { Pressure } from "../domain/queue.ts";
import { followed, pidsHeld } from "./end-places.ts";
import type { QueueRows } from "./queue-status.ts";

/** What a view of the queue gives this look. */
export interface SeenQueue {
  status: { pressure: Pressure };
  rows: QueueRows;
  /** What all the running jobs hold. */
  held: JobMemory;
}

/**
 * The one door to "who holds the memory". Under pressure only, else no other process is measured, the processes are
 * listed and then `read` reads the queue: a job that starts meanwhile is known as ours, and one that ends is dropped
 * at the exact reading. Nobody is named where the processes or the memory of a job cannot be told: a job is never
 * called an outsider.
 */
export function lookForHolder<V extends SeenQueue>(read: () => V): V & { holder?: Holder } {
  const listed = answered(() => (readPressure() === "normal" ? undefined : residents()));
  const view = read();
  const { status, rows, held } = view;
  if (!listed || status.pressure === "normal" || !held.complete) return view;
  const holder = answered(() => holderOf(listed, familyOf(rows), held.gb, memoryOf));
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
