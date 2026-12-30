import { type Advice, adviceOf, adviceOfAround } from "../domain/advice.ts";
import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import { basisOf, type Estimate, estimate, type Past } from "../domain/estimate.ts";
import type { Limits } from "../domain/machine.ts";
import type { Refusal } from "../domain/person-rules.ts";
import { type Lane, laneOf } from "../domain/queue.ts";
import type { Rule } from "../domain/rule.ts";
import type { Location } from "../domain/task.ts";
import { type FolderReads, judgedCommand, namedCommand } from "./known-command.ts";

export interface Explanation {
  rule: Rule;
  /** The folder a rule with `folder` is tested against. */
  location: Location;
  estimate: Estimate;
  lane: Lane;
  keepsPass: boolean;
  /** What the agent is told of it. */
  advice: Advice;
}

/** Who asks about a command, and what is known of it apart from the queue (see `domain/advice.ts`). */
export interface Asking {
  caller: string;
  /** The rule of the person that the command, a queued form, may go around. */
  around?: Refusal | undefined;
  ruledBy: () => Refusal | undefined;
  inside: () => boolean;
}

/** What the queue would do of a command, without running it. */
export async function queueView(
  line: NormalLine,
  path: string,
  rules: readonly Rule[],
  pastOf: (task: string) => Past,
  limits: Limits,
  digest: Digest,
  read?: FolderReads,
): Promise<Omit<Explanation, "advice">> {
  const { rule, ofWrapper, location, checks } = await judgedCommand(line, path, rules, read);
  const { task } = namedCommand(line, location, digest);
  const expected = estimate(pastOf(task.text), basisOf(rule, { given: null, ofWrapper }));
  const lane = laneOf(expected.cost, limits);
  return {
    rule,
    location,
    estimate: expected,
    lane,
    keepsPass: checks !== undefined,
  };
}

/** What the queue would do of a command, and what its agent is told of it. */
export async function explainCommand(
  line: NormalLine,
  path: string,
  rules: readonly Rule[],
  pastOf: (task: string) => Past,
  limits: Limits,
  digest: Digest,
  { caller, around, ruledBy, inside }: Asking,
  read?: FolderReads,
): Promise<Explanation> {
  const view = await queueView(line, path, rules, pastOf, limits, digest, read);
  const advice = around
    ? adviceOfAround(around, view.rule)
    : await adviceOf({ line, own: rules, caller, ruledBy, inside, judged: () => view });
  return { ...view, advice };
}
