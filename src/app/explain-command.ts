import { type Estimate, estimate, type Run } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { type Lane, laneOf } from "../domain/queue.ts";
import type { Rule } from "../domain/rule.ts";
import type { Location } from "../domain/task.ts";
import { knownCommand } from "./known-command.ts";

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
  command: readonly string[],
  path: string,
  rules: readonly Rule[],
  runsOf: (task: string) => readonly Run[],
  capacity: Capacity,
): Promise<Explanation> {
  const { rule, task, location, checks } = await knownCommand(command, path, rules);
  const expected = estimate(runsOf(task), rule.cost, null);
  return {
    rule,
    location,
    estimate: expected,
    lane: laneOf(expected.cost, capacity),
    keepsPass: checks !== undefined,
  };
}
