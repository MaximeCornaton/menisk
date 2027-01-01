import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import { basisOf, type Estimate, estimate, type Past } from "../domain/estimate.ts";
import type { Limits } from "../domain/machine.ts";
import type { Rule } from "../domain/rule.ts";
import type { Location } from "../domain/task.ts";
import { type JudgedCommand, namedCommand } from "./known-command.ts";

/** What the queue would do of a command. */
export interface CommandForecast {
  rule: Rule;
  /** The folder a rule with `folder` is tested against. */
  location: Location;
  estimate: Estimate;
  /** What the machine takes, for what is worth queuing on it. */
  limits: Pick<Limits, "queueFrom">;
  keepsPass: boolean;
}

/** What is asked of the queue about a command. */
export interface QueueReads {
  pastOf: (task: string) => Past;
  limits: Limits;
  digest: Digest;
}

/** For a command already judged by the rules. Runs nothing. */
export function queueView(
  line: NormalLine,
  { rule, ofWrapper, location, checks }: JudgedCommand,
  { pastOf, limits, digest }: QueueReads,
): CommandForecast {
  const { task } = namedCommand(line, location, digest);
  const expected = estimate(pastOf(task.text), basisOf(rule, { given: null, ofWrapper }));
  return {
    rule,
    location,
    estimate: expected,
    limits,
    keepsPass: checks !== undefined,
  };
}
