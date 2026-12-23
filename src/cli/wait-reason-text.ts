import type { Pressure, Standing, WaitReason } from "../domain/queue.ts";
import { pressureReason } from "../domain/queue.ts";
import { type Inline, v } from "./terminal/blocks.ts";

const BEHIND_THE_FIRST = "behind the first of its lane: ";
/** The one clause of a head that is false of a job behind it: this job is not the one that needs more than the lane holds. */
const FIRST_NEEDS_MORE = "that job needs more than the lane holds and waits for it to be empty";

/**
 * The one home of the words of a refusal. The banner of the machine, the line of a job on the screen and the
 * line an agent reads while its command waits all take their words from here, so they never differ. The
 * banner of a machine short of memory and of one out of it are the words `menisk status` always had.
 * Only `standingWords` and the sentence of the banner call this: a line says what a job stands on, never a reason bare.
 */
export function clauseOf(reason: WaitReason): Inline {
  switch (reason.why) {
    case "out of memory":
      return ["the machine is out of memory: a job starts only when none runs"];
    case "short of memory":
      return ["the machine is short of memory: large jobs run one at a time"];
    case "alone":
      return reason.big === "itself"
        ? ["this job needs more than its lane holds: it waits for the lane to be empty"]
        : ["a job in this lane needs more than it holds: this one waits for it to end"];
    case "at once":
      return [`${reason.jobs} jobs already run at once in this lane`];
    case "memory":
      return ["this lane lacks ", v.size(reason.gb), " for the first one"];
  }
}

/**
 * What a waiting job stands on: its own refusal when it is the head of its lane, and when it is behind the head,
 * that head's, told of the first job and not of this one.
 */
export function standingWords(standing: Standing): Inline {
  if (standing.kind === "head") return clauseOf(standing.reason);
  const { ahead } = standing;
  const first =
    ahead.why === "alone" && ahead.big === "itself" ? [FIRST_NEEDS_MORE] : clauseOf(ahead);
  return [BEHIND_THE_FIRST, ...first];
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
