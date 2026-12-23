import { elapsedHere, type Reading } from "./awake.ts";

/**
 * How long a condition has held without a break, counted by the one rule of a duration inside one process
 * (`elapsedHere`): the awake clock, so a sleep of the machine adds nothing. It counts readings of time, never samples,
 * since a sample comes late when the machine is starved.
 */
export interface Streak {
  /**
   * Takes the reading of a sample where the condition holds, or undefined where it does not, which ends the streak.
   * Gives the milliseconds the condition has held since the first reading of the streak.
   */
  observe(at: Reading | undefined): number;
  /** The longest the condition has held. */
  readonly longest: number;
}

export function streak(): Streak {
  let start: Reading | undefined;
  let longest = 0;
  return {
    get longest() {
      return longest;
    },
    observe(at) {
      if (at === undefined) {
        start = undefined;
        return 0;
      }
      start ??= at;
      // Whole milliseconds, once: the local clock reads fractions, and what is kept of a streak is an integer.
      const held = Math.round(elapsedHere(start, at));
      longest = Math.max(longest, held);
      return held;
    },
  };
}
