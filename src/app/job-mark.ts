import { NoAnswer, unlessNeverTold } from "../adapters/no-answer.ts";
import { livingAmong, thisProcess } from "../adapters/processes.ts";
import { type JobMark, markOf } from "../domain/job-mark.ts";
import type { ProcessIdentity } from "../domain/processes.ts";
import type { Environment } from "../domain/workers.ts";

/**
 * Whether the `menisk run` this mark names lives: what carries it is then inside its job. A dead run, or processes
 * that the system does not describe, is no mark. The row a mark names is judged by the sweep alone (`decide`).
 */
export function runLives({ run }: JobMark): boolean {
  return run !== undefined && told(() => livingAmong([run])(run)) === true;
}

/**
 * Whether what carries these variables is inside a job, by the run they name alone: they stay for good in a program that
 * outlives its job, and in all that is started from it. The hook and `explain` ask it; `menisk run` also has the row.
 */
export function insideJob(env: Environment): boolean {
  return runLives(markOf(env));
}

/** This `menisk run` as a mark names it, undefined where the system does not describe it. */
export function ownRun(): ProcessIdentity | undefined {
  return told(thisProcess);
}

/** Whether the system will never name this `menisk run`: one that it only fails to name this time has a name. */
export function neverNamed(): boolean {
  return told(() => unlessNeverTold(thisProcess) === undefined) === true;
}

/** What the system tells, undefined when it does not answer: it then tells of no living process. */
function told<T>(ask: () => T): T | undefined {
  try {
    return ask();
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return undefined;
  }
}
