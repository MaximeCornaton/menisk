import type { Pressure, WaitReason } from "../domain/queue.ts";
import { pressureReason } from "../domain/queue.ts";
import { type Inline, v } from "./terminal/blocks.ts";

/**
 * The one home of the words of a refusal. The banner of the machine, the line of a job on the screen and the
 * line an agent reads while its command waits all take their words from here, so they never differ. The
 * banner of a machine short of memory and of one out of it are the words `menisk status` always had.
 */
export function clauseOf(reason: WaitReason): Inline {
  switch (reason.why) {
    case "out of memory":
      return ["the machine is out of memory: a job starts only when none runs"];
    case "short of memory":
      return ["the machine is short of memory: large jobs run one at a time"];
    case "at once":
      return [`${reason.jobs} jobs already run at once in this lane`];
    case "memory":
      return ["this lane lacks ", v.size(reason.gb), " for the first one"];
  }
}

/** The clause as a sentence of its own. */
export function sentenceOf(reason: WaitReason): Inline {
  const [first, ...rest] = clauseOf(reason);
  return [
    typeof first === "string" ? first.charAt(0).toUpperCase() + first.slice(1) : "",
    ...rest,
    ".",
  ];
}

/** What a machine under pressure tells before anything else, none when it is normal. */
export function bannerOf(pressure: Pressure): Inline | undefined {
  const reason = pressureReason(pressure);
  return reason ? sentenceOf(reason) : undefined;
}
