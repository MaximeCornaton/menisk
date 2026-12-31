import type { Reading } from "../domain/awake.ts";
import { awakeMilliseconds } from "./awake.ts";
import { NoAnswer } from "./no-answer.ts";

/** The one way to read time: an instant and the duration that goes with it come from one reading. */
export interface Clock {
  now(): Reading;
  /**
   * Why the awake clock could not be read, when it could not. From the first failure to the end of the process every
   * reading has no awake part (`awake: null`), and the rules fall back as they say (`lasted`, `elapsedHere`), so the
   * machine behaves as it did before the awake clock and nothing fails. Undefined while the clock is read.
   */
  readonly unread: string | undefined;
}

/**
 * A clock from the awake clock of the system, the wall clock and the clock of this process. A reading is made at the
 * first call, never at the load of the module: a hook loads it, and reads it only to limit what it asks git. A failure
 * of the awake clock is kept for the life of the process: a clock that fails and answers again would mix two states in
 * one process. This is the only code of Menisk that reads a clock (`tests/architecture.test.ts` keeps it so).
 */
export function clockOf(
  awake: () => number,
  wall: () => number = Date.now,
  local: () => number = performance.now.bind(performance),
): Clock {
  let unread: string | undefined;
  return {
    get unread() {
      return unread;
    },
    now() {
      const at = { wall: wall(), local: local() };
      if (unread !== undefined) return { ...at, awake: null };
      try {
        return { ...at, awake: awake() };
      } catch (error) {
        if (!(error instanceof NoAnswer)) throw error;
        unread = error.message;
        return { ...at, awake: null };
      }
    },
  };
}

export const clock: Clock = clockOf(awakeMilliseconds);
