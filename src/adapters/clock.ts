import type { Reading } from "../domain/awake.ts";
import { awakeMilliseconds } from "./awake.ts";
import { NoAnswer } from "./no-answer.ts";

/** The one way to read time: an instant and the duration that goes with it come from one reading. */
export interface Clock {
  now(): Reading;
  /**
   * Why the awake clock could not be read, when it could not: every reading then counts as the wall clock does, so
   * the machine behaves as it did before the awake clock, and nothing fails. Undefined while the clock is read.
   */
  readonly unread: string | undefined;
}

/**
 * A clock from the awake clock of the system and the wall clock. A reading is made at the first call, never at the
 * load of the module: a hook loads it and never reads it. This is the only code of Menisk that reads the wall clock
 * (`tests/architecture.test.ts` keeps it so).
 */
export function clockOf(awake: () => number, wall: () => number = Date.now): Clock {
  let unread: string | undefined;
  return {
    get unread() {
      return unread;
    },
    now() {
      const at = wall();
      if (unread !== undefined) return { wall: at, awake: at };
      try {
        return { wall: at, awake: awake() };
      } catch (error) {
        if (!(error instanceof NoAnswer)) throw error;
        unread = error.message;
        return { wall: at, awake: at };
      }
    },
  };
}

export const clock: Clock = clockOf(awakeMilliseconds);
