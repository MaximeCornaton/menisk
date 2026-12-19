import type { ProcessIdentity } from "../../domain/processes.ts";

/**
 * Asks one process to end (TERM), or forces it (KILL), when it is still the one whose start was read: a pid that
 * names another process now is not touched. Nothing is thrown for a process that has ended or is not ours.
 */
export const ending =
  (startOf: (pid: number) => string | undefined) =>
  ({ pid, born }: ProcessIdentity, force: boolean): void => {
    if (startOf(pid) !== born) return;
    try {
      process.kill(pid, force ? "SIGKILL" : "SIGTERM");
    } catch (error) {
      // It has ended, or it belongs to another user (a command behind sudo).
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code !== "ESRCH" && code !== "EPERM") throw error;
    }
  };
