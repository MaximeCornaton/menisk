import { NoAnswer } from "../adapters/no-answer.ts";
import { identityOf, thisProcess } from "../adapters/processes.ts";
import { JOB_VARIABLE, type JobMark, markText } from "../domain/job-mark.ts";
import type { Environment } from "../domain/workers.ts";

/**
 * Whether what carries this mark is inside a job that runs, and so in its place: the one answer, whether the queue
 * can be asked or not. A job of the queue is among the running ones, which are `running`: none where the queue cannot
 * be asked. A job beside it runs as long as its `menisk run`. A mark of a job that is gone, or of a process that the
 * system does not describe, is no mark.
 */
export function runsInside(mark: JobMark | undefined, running: readonly { id: number }[]): boolean {
  if (mark === undefined) return false;
  if ("id" in mark) return running.some((job) => job.id === mark.id);
  try {
    return identityOf(mark.run.pid)?.born === mark.run.born;
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return false;
  }
}

/** The variables of a command inside the job of this mark. */
export function marked(env: Environment, mark: JobMark): Environment {
  return { ...env, [JOB_VARIABLE]: markText(mark) };
}

/**
 * The variables of a command beside the queue, which this process answers for. A system that does not describe this
 * process gives no mark: what the command starts arrives as any job.
 */
export function markedBeside(env: Environment): Environment {
  try {
    return marked(env, { run: thisProcess() });
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    return env;
  }
}
