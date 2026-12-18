import type { Place } from "../app/wait-for-turn.ts";
import { v } from "./terminal/blocks.ts";
import { forAgent } from "./terminal/terminal.ts";

/**
 * What an agent reads each time its command waits, so one short line that never grows:
 * `waiting, place 1 of 3 in the large jobs, needs about 4.0GB`.
 */
export const waitLine = ({ place, of, lane, cost, short }: Place): string =>
  forAgent([
    `waiting, place ${place} of ${of} in the ${lane} jobs, needs about `,
    v.size(cost),
    short ? ", the machine is short of memory" : "",
  ]);
