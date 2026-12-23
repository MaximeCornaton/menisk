import { LockBusy } from "../domain/acts.ts";

/** The machine, git or the database did not answer this time. Asked again, it may. */
export class NoAnswer extends Error {}

/** Another process holds the database. The one answer that a write which must be done waits for. */
export class Busy extends NoAnswer {}

/**
 * Runs `act` and words the lock it was refused, in the one place for every store: `Busy`, a sentence for the person,
 * in the words of the store that met it. Any other error stays what it is.
 */
export function sayingBusy<T>(act: () => T, words: string): T {
  try {
    return act();
  } catch (error) {
    if (error instanceof LockBusy) throw new Busy(words, { cause: error });
    throw error;
  }
}

/**
 * The system will never tell: not a missing answer to ask for again, but a system Menisk cannot read
 * (Linux without cgroup v2 hides the limits of a container). Work goes on beside the queue.
 */
export class Unsupported extends Error {}
