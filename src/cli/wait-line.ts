import type { Place } from "../app/wait-for-turn.ts";
import { size } from "./terminal/values.ts";

/**
 * What an agent reads each time its command waits, so one short line that never grows:
 * `waiting, place 1 of 3 in the large jobs, needs about 4.0 GB`.
 */
export const waitLine = ({ place, of, lane, cost, short }: Place): string =>
  `waiting, place ${place} of ${of} in the ${lane} jobs, needs about ${size(cost, "person")}${short ? ", the machine is short of memory" : ""}`;
