import { NoAnswer } from "../adapters/no-answer.ts";
import { leavingPrograms, residents } from "../adapters/processes.ts";
import { type Holder, holderOf } from "../domain/holder.ts";
import type { Pressure } from "../domain/queue.ts";
import { followed, pidsHeld } from "./end-places.ts";
import { type Looked, measuredBy } from "./queue-status.ts";

/** Who holds the memory, asked with the pressure of a view and the rows of its look. */
export type HolderLook = (pressure: Pressure, looked: Looked) => Holder | undefined;

/**
 * The one door to "who holds the memory", asked only under pressure: else no process is listed. Nobody is named
 * where the processes or the memory of a job cannot be told: a job is never called an outsider.
 */
export const lookForHolder: HolderLook = (pressure, looked) => {
  if (pressure === "normal") return undefined;
  try {
    // Listed before what the rows hold is read: what a job starts in between is in neither list, so never outside.
    // The rows are those of the look: a job that entered after it can count outside, for this one answer.
    const processes = residents();
    const measure = measuredBy();
    const jobs = looked.running.map(measure);
    if (!jobs.every((job) => job.usedComplete)) return undefined;
    const jobsGb = jobs.reduce((sum, job) => sum + (job.used ?? 0), 0);
    return holderOf(processes, familyOf(looked), jobsGb);
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return undefined;
  }
};

/**
 * The pids of the queue: of every row, what lives of its `menisk run`, its guard or command and what it holds,
 * whether its place is counted or not. With them, the programs on their way out, those `stuckPrograms` tells of
 * among them: they have ended.
 */
function familyOf({ waiting, running, stops }: Looked): Set<number> {
  const rows = followed([...running, ...waiting], stops).flatMap((one) => [
    ...(one.alive.wrapper ? [one.job.pid] : []),
    ...(one.alive.command && one.job.command ? [one.job.command.pid] : []),
    ...pidsHeld(one),
  ]);
  return new Set([...rows, ...leavingPrograms().map(({ pid }) => pid)]);
}
