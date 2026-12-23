import { b } from "../../src/cli/terminal/blocks.ts";
import { standingWords } from "../../src/cli/wait-reason-text.ts";
import type { WaitReason } from "../../src/domain/queue.ts";
import { piped } from "../terminal.ts";

/** What tells one reason apart from another: its `why`, and for `alone` which job is the big one. */
type ReasonKind =
  Exclude<WaitReason["why"], "alone"> | `alone ${Extract<WaitReason, { why: "alone" }>["big"]}`;

/** One reason of every kind: a kind of reason added to the queue is a type error here until it is listed. */
const EVERY_REASON: Record<ReasonKind, WaitReason> = {
  "out of memory": { why: "out of memory" },
  "short of memory": { why: "short of memory" },
  "alone itself": { why: "alone", big: "itself" },
  "alone another": { why: "alone", big: "another" },
  "at once": { why: "at once", jobs: 3 },
  memory: { why: "memory", gb: 2 },
};

export const everyReason = (): WaitReason[] => Object.values(EVERY_REASON);

/** A clause with its figures left out: what a host decides (how much memory it has) is not what a test checks. */
export function shapeOf(clause: string): string {
  return clause.replace(/\d+(\.\d+)?/g, "N");
}

/** The shapes of what a head says, for every reason there is, from the words themselves. */
export function everyClauseShape(): string[] {
  return everyReason().map((reason) =>
    shapeOf(piped([b.note(standingWords({ kind: "head", reason }))])),
  );
}
