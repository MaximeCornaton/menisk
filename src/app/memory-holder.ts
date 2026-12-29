import { NoAnswer } from "../adapters/no-answer.ts";
import {
  isLiving,
  leavingPrograms,
  memoryOf,
  memoryOfThese,
  residents,
} from "../adapters/processes.ts";
import { type Holder, holderOf } from "../domain/holder.ts";
import type { Pressure } from "../domain/queue.ts";
import { followed, pidsHeld } from "./end-places.ts";
import type { Looked } from "./queue-status.ts";

/**
 * The one door to "who holds the memory", asked only under pressure: else no other process is measured. Nobody is
 * named where the processes or the memory of a job cannot be told: a job is never called an outsider.
 */
export function lookForHolder(pressure: Pressure, looked: Looked): Holder | undefined {
  if (pressure === "normal") return undefined;
  try {
    // In this order: what a job starts after the list is in neither, and what ended meanwhile is dropped.
    const listed = residents();
    const { family, jobs } = queueOf(looked);
    if (!jobs.complete) return undefined;
    const living = listed.filter(({ pid }) => isLiving(pid));
    return holderOf(living, family, jobs.gb, memoryOf);
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return undefined;
  }
}

/**
 * The pids of the queue, of every row, counted or not, with the programs on their way out (they have ended), and the
 * memory of what the running jobs hold.
 */
function queueOf({ waiting, running, stops }: Looked) {
  const jobs = followed(running, stops);
  const held = [...new Set(jobs.flatMap((one) => pidsHeld(one)))];
  const own = [...jobs, ...followed(waiting, stops)].flatMap(({ job, alive }) => [
    ...(alive.wrapper ? [job.pid] : []),
    ...(alive.command && job.command ? [job.command.pid] : []),
  ]);
  const leaving = leavingPrograms().map(({ pid }) => pid);
  return { family: new Set([...held, ...own, ...leaving]), jobs: memoryOfThese(held) };
}
