import { Busy } from "../adapters/no-answer.ts";
import type { Act, Attempt } from "../domain/acts.ts";

/** What the acts run through an executor do, given the attempt that one try is. */
type Work<T> = (attempt: Attempt) => T;

/** Milliseconds between the tries of a yielding act, so that a process that waits for the queue does not spin. */
const PAUSE = 100;

/**
 * The executor of a blocking act: one try that waits the whole of what is left of the budget of its act, in one
 * synchronous wait, and says how it ended, once. A busy queue is `Busy`, which whoever asks words.
 */
export function blocking<T>(act: Act, work: Work<T>): T {
  try {
    const result = work(act.attempt());
    act.report("served");
    return result;
  } catch (error) {
    if (error instanceof Busy) act.report("gave-up");
    throw error;
  }
}

/**
 * The executor of a yielding act: does a write that must be done, again while the queue is busy and the budget of the
 * act is not spent (checked after each try, so that the last one is made whatever is left), with a pause between tries.
 * Only that: a queue that cannot be used at all is another answer, and is not waited for. Says how it ended, once.
 */
export async function whileBusy<T>(act: Act, work: Work<T>): Promise<T> {
  for (;;) {
    try {
      const result = work(act.nextTry());
      act.report("served");
      return result;
    } catch (error) {
      if (!(error instanceof Busy)) throw error;
      if (act.remaining() <= 0) {
        act.report("gave-up");
        throw error;
      }
    }
    await Bun.sleep(PAUSE);
  }
}

/** The executor that the table gives to an act: for a flow that two acts run, a blocking one and a yielding one. */
export async function performed<T>(act: Act, work: Work<T>): Promise<T> {
  return act.executor === "yielding" ? whileBusy(act, work) : blocking(act, work);
}
