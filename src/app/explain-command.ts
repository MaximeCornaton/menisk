import type { NormalLine } from "../domain/command-line.ts";
import { describesNothing } from "../domain/default-rules.ts";
import type { Digest } from "../domain/digest.ts";
import { type Estimate, estimate, type Past } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { type Lane, laneOf } from "../domain/queue.ts";
import type { Rule } from "../domain/rule.ts";
import type { Location } from "../domain/task.ts";
import { judgedCommand, namedCommand } from "./known-command.ts";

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
  capacity: Capacity,
  digest: Digest,
): Promise<Explanation> {
  const { rule, ofWrapper, location, checks } = await judgedCommand(line, path, rules);
  const { task } = namedCommand(line, location, digest);
  const expected = estimate(pastOf(task.text), {
    fallback: rule.cost,
    given: null,
    unknown: describesNothing(rule),
    ofWrapper,
  });
  return {
    rule,
    location,
    estimate: expected,
    lane: laneOf(expected.cost, capacity),
    keepsPass: checks !== undefined,
  };
}
