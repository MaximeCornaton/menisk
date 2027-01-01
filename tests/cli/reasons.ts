import { b } from "../../src/cli/terminal/blocks.ts";
import { waitWords } from "../../src/cli/wait-reason-text.ts";
import { type Big, HEAD_PATIENCE, type WaitReason } from "../../src/domain/queue.ts";
import { piped } from "../terminal.ts";

/** What tells one reason apart from another: its `why`, and for `alone` which job is the big one. */
type ReasonKind = Exclude<WaitReason["why"], "alone"> | `alone ${Big}`;

/** One reason of every kind: a kind of reason added to the queue is a type error here until it is listed. */
const EVERY_REASON: Record<ReasonKind, WaitReason> = {
  "out of memory": { why: "out of memory" },
  "short of memory": { why: "short of memory", room: 10 },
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

/** The shapes of what the wait line says of a head, passed or not, for every reason there is, from the words. */
export function everyClauseShape(): string[] {
  return everyReason().flatMap((reason) =>
    [{}, { passable: HEAD_PATIENCE }].map((passing) =>
      shapeOf(piped([b.note(waitWords({ kind: "refused", reason, ...passing }))])),
    ),
  );
}
