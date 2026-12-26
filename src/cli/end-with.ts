import type { Exit } from "../domain/exits.ts";

/** Ends the process now, with an `Exit`: the one immediate end of the program. */
export function endWith(exit: Exit): never {
  process.exit(exit.status);
}

/** Settles with the ending of the program, once it is known. */
const known = Promise.withResolvers<Exit>();

/** Gives the status the process ends with once its work is done: the one place that sets it. */
export function setExitStatus(exit: Exit): void {
  process.exitCode = exit.status;
  known.resolve(exit);
}

/**
 * Lets the process last no longer than this many milliseconds once its status is given, and end with it. The timer
 * keeps nothing: a process that has no more to do ends before.
 */
export async function endWithin(bound: number): Promise<void> {
  const exit = await known.promise;
  setTimeout(() => endWith(exit), bound).unref();
}
