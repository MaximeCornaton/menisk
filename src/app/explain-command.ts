import { type Estimate, estimate, type Run } from "../domain/estimate.ts";
import type { Rule } from "../domain/rule.ts";
import { knownCommand } from "./known-command.ts";

export interface Explanation {
  rule: Rule;
  estimate: Estimate;
  keepsPass: boolean;
}

/** What the queue would do of a command, without running it. */
export async function explainCommand(
  command: readonly string[],
  path: string,
  rules: readonly Rule[],
  runsOf: (task: string) => readonly Run[],
): Promise<Explanation> {
  const { rule, task, checks } = await knownCommand(command, path, rules);
  return {
    rule,
    estimate: estimate(runsOf(task), rule.cost, null),
    keepsPass: checks !== undefined,
  };
}
