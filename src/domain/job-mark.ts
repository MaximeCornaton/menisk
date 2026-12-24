import type { ProcessIdentity } from "./processes.ts";

/** The variable that names, to whatever a job starts, the job it runs in. */
export const JOB_VARIABLE = "MENISK_JOB";

/** Which job that is: one of the queue, by the id of its row, or one beside it, by its `menisk run`, which lives as long. */
export type JobMark = { id: number } | { run: ProcessIdentity };

export function markText(mark: JobMark): string {
  return "id" in mark ? String(mark.id) : `${mark.run.pid}@${mark.run.born}`;
}

/** What the value of the variable says; undefined when there is none, or it cannot be read. */
export function markOf(text: string | undefined): JobMark | undefined {
  const [, id, pid, born] = /^(?:(\d+)|(\d+)@(.+))$/.exec(text ?? "") ?? [];
  if (id) return { id: Number(id) };
  return pid && born ? { run: { pid: Number(pid), born } } : undefined;
}
