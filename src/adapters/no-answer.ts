/** The machine, git or the database did not tell. Asked again, it may, unless the answer is `RefusedFact`. */
export class NoAnswer extends Error {}

/** Another process holds the database. The one answer that a write which must be done waits for. */
export class Busy extends NoAnswer {}

/**
 * The system will not tell this process a fact: a sandbox refuses it, or there is none. Unknown like any `NoAnswer`,
 * but asked again it says the same, so nobody waits for it. Work takes turns beside the queue.
 */
export class RefusedFact extends NoAnswer {
  /** Tells it from a passing `NoAnswer` to the type checker too. */
  readonly forGood = true;
}

/** The file of the connection is gone or was replaced: the connection let it go, and the next act opens what lies there. */
export class FileGone extends Error {}

/**
 * The system will never tell: not a missing answer to ask for again, but a system Menisk cannot read
 * (Linux without cgroup v2 hides the limits of a container). Work goes on beside the queue.
 */
export class Unsupported extends Error {}

/**
 * A file of Menisk (the queue, its folder, the key) cannot be used. The machine can be read, so the commands that meet
 * it still take turns: one at a time beside the queue.
 */
export class Unusable extends Unsupported {}

/** Whether asking again is no use: the one rule of what no wait may go on for. */
export const isForGood = (error: unknown): error is RefusedFact | Unsupported =>
  error instanceof RefusedFact || error instanceof Unsupported;

/** What a read tells, undefined where it never will: a failure of this time only is thrown on. */
export function unlessNeverTold<Fact>(read: () => Fact): Fact | undefined {
  try {
    return read();
  } catch (error) {
    if (isForGood(error)) return undefined;
    throw error;
  }
}
