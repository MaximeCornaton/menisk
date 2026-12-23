import type { Exit } from "../domain/exits.ts";

/** Ends the process now, with an `Exit`: the one immediate end of the program. */
export function endWith(exit: Exit): never {
  process.exit(exit.status);
}

/** Gives the status the process ends with once its work is done: the one place that sets it. */
export function setExitStatus(exit: Exit): void {
  process.exitCode = exit.status;
}
