import type { ProcessIdentity } from "./processes.ts";
import type { Environment } from "./workers.ts";

/** The variable that names, to whatever a job starts, the `menisk run` it runs under: it lives as long as the job. */
export const RUN_VARIABLE = "MENISK_RUN";
/** The variable that names the row of that job, a bare number as 0.9.0 reads it; a job with no row does not set it. */
export const JOB_VARIABLE = "MENISK_JOB";

/** What the variables of a command say of the job it runs in: each part is there or not. */
export interface JobMark {
  run: ProcessIdentity | undefined;
  id: number | undefined;
}

/** What `env` says; a value that cannot be read is no part of a mark. */
export function markOf(env: Environment): JobMark {
  const [, pid, born] = /^(\d+)@(.+)$/.exec(env[RUN_VARIABLE] ?? "") ?? [];
  const id = /^\d+$/.exec(env[JOB_VARIABLE] ?? "")?.[0];
  return {
    run: pid && born ? { pid: Number(pid), born } : undefined,
    id: id ? Number(id) : undefined,
  };
}

/** The variables of a command inside the job of this mark. A part the mark lacks stays as it was inherited. */
export function marked(env: Environment, { run, id }: JobMark): Environment {
  return {
    ...env,
    ...(run && { [RUN_VARIABLE]: `${run.pid}@${run.born}` }),
    ...(id !== undefined && { [JOB_VARIABLE]: String(id) }),
  };
}
