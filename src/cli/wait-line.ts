import type { Place } from "../app/wait-for-turn.ts";
import { v } from "./terminal/blocks.ts";
import { forAgent } from "./terminal/terminal.ts";
import { passingRule, stationWords } from "./wait-reason-text.ts";

/**
 * What an agent reads each time its command waits, so one short line that never grows:
 * `waiting, place 1 of 3 in the large jobs, needs about 4.0GB, 3 jobs already run at once in this lane`.
 */
export const waitLine = ({ place, of, lane, cost, station }: Place): string =>
  forAgent([
    `waiting, place ${place} of ${of} in the ${lane} jobs, needs about `,
    v.size(cost),
    ", ",
    ...stationWords(station),
    ...passingRule(station),
  ]);
