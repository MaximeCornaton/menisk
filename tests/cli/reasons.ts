import { b } from "../../src/cli/terminal/blocks.ts";
import { clauseOf } from "../../src/cli/wait-reason-text.ts";
import type { WaitReason } from "../../src/domain/queue.ts";
import { piped } from "../terminal.ts";

/** One reason of every kind: a kind of reason added to the queue is a type error here until it is listed. */
const EVERY_REASON: Record<WaitReason["why"], WaitReason> = {
  "out of memory": { why: "out of memory" },
  "short of memory": { why: "short of memory" },
  alone: { why: "alone", big: "itself" },
  "at once": { why: "at once", jobs: 3 },
  memory: { why: "memory", gb: 2 },
};
const OTHER_ALONE: WaitReason = { why: "alone", big: "another" };

/** A clause with its figures left out: what a host decides (how much memory it has) is not what a test checks. */
export function shapeOf(clause: string): string {
  return clause.replace(/\d+(\.\d+)?/g, "N");
}

/** The shapes of the clause of every reason there is, from the words themselves. */
export function everyClauseShape(): string[] {
  return [...Object.values(EVERY_REASON), OTHER_ALONE].map((reason) =>
    shapeOf(piped([b.note(clauseOf(reason))])),
  );
}
