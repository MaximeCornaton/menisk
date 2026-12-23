import { type Content, contentOf } from "../adapters/git.ts";
import { NoAnswer } from "../adapters/no-answer.ts";
import type { Task } from "../domain/task.ts";

export type { Content };

/** Reads the files of a check as they are now. Undefined when they cannot be told. */
export type ContentReader = () => Promise<Content | undefined>;

/**
 * The one home of "read the content now": a job reads it at its arrival, again before a pass answers, and again
 * at its end. A rule with no checks has no content. An answer that git does not give reads like files that cannot
 * be told: unknown, so the job runs and keeps no pass.
 */
export function contentReader(
  task: Task,
  checks: string | undefined,
  read: typeof contentOf = contentOf,
): ContentReader {
  return async () => {
    if (checks === undefined) return undefined;
    try {
      return await read(task.text, checks);
    } catch (error) {
      if (error instanceof NoAnswer) return undefined;
      throw error;
    }
  };
}
