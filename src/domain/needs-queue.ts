import { describesNothing } from "./default-rules.ts";
import type { Estimate } from "./estimate.ts";
import type { Lane } from "./queue.ts";
import { isRefused, type Rule } from "./rule.ts";

/** Too large to run outside of the queue, or not to be run at all. */
export function needsQueue(rule: Rule, { from }: Estimate, lane: Lane): boolean {
  if (isRefused(rule, false)) return true;
  // The cost of a command no rule describes is a precaution. Only its own runs or its kind say what it needs.
  if (describesNothing(rule) && from === "default") return false;
  return lane === "large";
}
