import { isDirect, type NormalLine } from "./command-line.ts";
import { describesNothing } from "./default-rules.ts";
import type { Estimate } from "./estimate.ts";
import type { Lane } from "./queue.ts";
import { isRefused, type Rule } from "./rule.ts";

/**
 * Why an agent is not told of a command: the hook does not look at such a line, nothing says it needs much, or it needs
 * little enough to run at once.
 */
export type Silence = "unread" | "unmeasured" | "small";

/**
 * The one answer to "is the agent told to queue this command": undefined when it is, too large to run outside of the
 * queue or not to be run at all, else why not. The hook asks it, and `explain` says it.
 */
export function silenceOf({
  line,
  rule,
  estimate: { from },
  lane,
}: {
  line: NormalLine;
  rule: Rule;
  estimate: Estimate;
  lane: Lane;
}): Silence | undefined {
  if (!isDirect(line)) return "unread";
  if (isRefused(rule, false)) return undefined;
  // The cost of a command no rule describes is a precaution. Only its own runs or its kind say what it needs.
  if (describesNothing(rule) && from === "default") return "unmeasured";
  return lane === "large" ? undefined : "small";
}
