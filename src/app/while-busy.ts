import { clock } from "../adapters/clock.ts";
import { Busy } from "../adapters/no-answer.ts";
import { CRITICAL_WAIT } from "../domain/container.ts";

const PAUSE = 100;

/**
 * Does a write that must be done, again while the database is busy, for up to `wait` ms of awake time. Only that:
 * a database that cannot be used at all is another answer, and is not waited for.
 */
export async function whileBusy<T>(work: () => T, wait = CRITICAL_WAIT): Promise<T> {
  for (const deadline = clock.now().awake + wait; ; await Bun.sleep(PAUSE)) {
    try {
      return work();
    } catch (error) {
      if (!(error instanceof Busy) || clock.now().awake >= deadline) throw error;
    }
  }
}
