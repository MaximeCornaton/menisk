import { LockBusy } from "../domain/acts.ts";

/** The machine, git or the database did not answer this time. Asked again, it may. */
export class NoAnswer extends Error {}

/** Another process holds the database. The one answer that a write which must be done waits for. */
export class Busy extends NoAnswer {}

/** The file of the connection is gone or was replaced: the connection let it go, and the next act opens what lies there. */
export class FileGone extends Error {}

/** What a store says of the database it holds when an act gets no answer. */
export interface Words {
  busy: string;
  gone: string;
}

/** Every such sentence about one database, from its one noun: `busyLater` is for who may ask again by hand. */
export function wordsOf(noun: string) {
  const busy = `${noun} is busy`;
  return {
    busyNow: busy,
    busyLater: `${busy}, try again in a moment`,
    gone: `${noun} was deleted`,
  };
}

/**
 * Runs `act` and words what it got no answer for, in the one place for every store: a lock it was refused is `Busy`, a
 * file that is gone `NoAnswer`, each a sentence for the person. Any other error stays what it is.
 */
export function saying<T>(act: () => T, { busy, gone }: Words): T {
  try {
    return act();
  } catch (error) {
    if (error instanceof LockBusy) throw new Busy(busy, { cause: error });
    if (error instanceof FileGone) throw new NoAnswer(gone, { cause: error });
    throw error;
  }
}

/**
 * The system will never tell: not a missing answer to ask for again, but a system Menisk cannot read
 * (Linux without cgroup v2 hides the limits of a container). Work goes on beside the queue.
 */
export class Unsupported extends Error {}
