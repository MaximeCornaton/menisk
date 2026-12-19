import type { Place } from "../app/wait-for-turn.ts";
import type { WaitReason } from "../domain/queue.ts";
import { type Inline, v } from "./terminal/blocks.ts";
import { forAgent } from "./terminal/terminal.ts";

/** What stops the lane, in the words of an agent. The same refusal `admit` gave: nothing is weighed again here. */
function because(reason: WaitReason): Inline {
  switch (reason.why) {
    case "out of memory":
      return ["the machine is out of memory"];
    case "short of memory":
      return ["the machine is short of memory"];
    case "at once":
      return [`${reason.jobs} jobs already run at once in this lane`];
    case "memory":
      return ["this lane lacks ", v.size(reason.gb), " for the first one"];
  }
}

/**
 * What an agent reads each time its command waits, so one short line that never grows:
 * `waiting, place 1 of 3 in the large jobs, needs about 4.0GB, 3 jobs already run at once in this lane`.
 */
export const waitLine = ({ place, of, lane, cost, reason }: Place): string =>
  forAgent([
    `waiting, place ${place} of ${of} in the ${lane} jobs, needs about `,
    v.size(cost),
    ...(reason ? [", ", ...because(reason)] : []),
  ]);
