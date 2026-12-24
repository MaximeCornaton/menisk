import { NoAnswer } from "../adapters/no-answer.ts";
import { livingAmong, thisProcess } from "../adapters/processes.ts";
import type { JobMark } from "../domain/job-mark.ts";
import type { ProcessIdentity } from "../domain/processes.ts";

/**
 * Whether the `menisk run` this mark names lives: what carries it is then inside its job. A dead run, or processes
 * that the system does not describe, is no mark. The row a mark names is judged by the sweep alone (`decide`).
 */
export function runLives({ run }: JobMark): boolean {
  return run !== undefined && told(() => livingAmong([run])(run)) === true;
}

/** This `menisk run` as a mark names it, undefined where the system does not describe it. */
export function ownRun(): ProcessIdentity | undefined {
  return told(thisProcess);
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
