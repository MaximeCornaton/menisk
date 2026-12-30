import { PATIENCE } from "../domain/end-of-place.ts";
import type { RunEnding } from "../domain/exits.ts";
import type { ShownLine } from "../domain/task.ts";
import { MINUTE, SECOND } from "../domain/units.ts";
import type { Supervised } from "./supervise.ts";

/** What says how a command ended. */
export interface Telling {
  say: (text: string) => void;
  /** The figures of a line, in the units of whoever reads it. */
  units: {
    minutes: (minutes: number) => string;
    size: (gb: number) => string;
  };
}

/** Said when the stop of a command ends with something of it still there. */
export const STILL_THERE = "something of it is still there after the stop";
/** The same for a job with a place, which is kept for it (`settleRun`): the sweeps end it (`isFree`). */
export const PLACE_HELD = `${STILL_THERE}: its place is held until that ends, or ${PATIENCE.lastWait / SECOND} s after the KILL`;

/**
 * What the caller is told of a command that ended, and how it ends. Every end has its line or its silence. The command
 * is said as a store shows it: what reads this stderr (an agent, a log) keeps it.
 */
export function exitOf(
  result: Supervised,
  { say, units }: Telling,
  minutes: number,
  { text: line }: ShownLine,
  placed: boolean,
): RunEnding {
  if (result.left) say(placed ? PLACE_HELD : STILL_THERE);
  switch (result.end) {
    case "exited":
      return result.status;
    case "stopped":
      return "stopped";
    case "unwatched":
      say(`the guard of its container ended without a report, so the command was stopped: ${line}`);
      return "catchAll";
    case "too long":
      say(`stopped after ${units.minutes(minutes)} (--timeout allows more): ${line}`);
      return "tooLong";
    case "runaway":
      say(
        `stopped after ${units.minutes(result.span / MINUTE)} above ${units.size(result.threshold)} with the memory under pressure (peak ${units.size(result.peak)}): it leaks or loops, run it again once that is fixed: ${line}`,
      );
      return "runaway";
  }
}
