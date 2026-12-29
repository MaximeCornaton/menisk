import { elapsedHere, type Reading } from "./awake.ts";
import type { ProcessIdentity } from "./processes.ts";
import { SECOND } from "./units.ts";

/** A program on its way out, and the moment this process first saw it so. */
export interface Leaving extends ProcessIdentity {
  since: Reading;
}

/**
 * A program that crashes is on its way out until its reporter has read it. Measured with the reporter of macOS on a
 * loaded Mac: a few milliseconds, for 2 GB as for 100 MB. The one of an application may read more, so the margin is wide.
 */
export const LONGEST_REPORT = 2 * SECOND;

/** How long between two looks of one who waits for them to be gone. */
export const LOOK_AGAIN = SECOND / 10;

/** Those on their way out at `at`: one that was so already keeps its moment, and a reused pid is another program. */
export function leavingAt(
  before: readonly Leaving[],
  now: readonly ProcessIdentity[],
  at: Reading,
): Leaving[] {
  const seen = new Map(before.map((one) => [one.pid, one]));
  return now.map(({ pid, born }) => {
    const known = seen.get(pid);
    return { pid, born, since: known?.born === born ? known.since : at };
  });
}

/** Whether it leaves for longer than any crash that is being reported: nothing answers for it. */
export const isStuck = ({ since }: Leaving, at: Reading): boolean =>
  elapsedHere(since, at) >= LONGEST_REPORT;
