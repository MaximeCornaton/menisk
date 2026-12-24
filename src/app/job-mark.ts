import { NoAnswer } from "../adapters/no-answer.ts";
import { livingAmong, thisProcess } from "../adapters/processes.ts";
import { isAlive } from "../domain/end-of-place.ts";
import type { JobMark } from "../domain/job-mark.ts";
import type { JobHolders, ProcessIdentity } from "../domain/processes.ts";

/**
 * Whether what carries this mark is inside a job that runs, and so in its place: the one answer, whether the queue
 * can be read or not. Its `menisk run` lives; or the row it names is a running job that something still holds, which
 * `jobOf` reads and which is not asked when the first answer is enough. A dead mark, or processes that the system does
 * not describe, is no mark.
 */
export function runsInside(
  { run, id }: JobMark,
  jobOf: (id: number) => JobHolders | undefined,
): boolean {
  if (run && told(() => livingAmong([run])(run))) return true;
  const job = id === undefined ? undefined : jobOf(id);
  if (!job) return false;
  return told(() => {
    const lives = livingAmong([job, job.command]);
    return isAlive({ wrapper: lives(job), command: lives(job.command) });
  });
}

/** This `menisk run` as a mark names it, undefined where the system does not describe it. */
export function ownRun(): ProcessIdentity | undefined {
  try {
    return thisProcess();
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return undefined;
  }
}

/** A system that does not answer tells of no living process. */
function told(ask: () => boolean): boolean {
  try {
    return ask();
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return false;
  }
}
