import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import { basisOf, type Estimate, estimate, type Past } from "../domain/estimate.ts";
import type { Limits } from "../domain/machine.ts";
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
}

/** What the queue would do of a command, without running it. */
export async function explainCommand(
  line: NormalLine,
  path: string,
  rules: readonly Rule[],
  pastOf: (task: string) => Past,
  limits: Limits,
  digest: Digest,
  read?: FolderReads,
): Promise<Explanation> {
  const { rule, ofWrapper, location, checks } = await judgedCommand(line, path, rules, read);
  const { task } = namedCommand(line, location, digest);
  const expected = estimate(pastOf(task.text), basisOf(rule, { given: null, ofWrapper }));
  return {
    rule,
    location,
    estimate: expected,
    lane: laneOf(expected.cost, limits),
    keepsPass: checks !== undefined,
  };
}
