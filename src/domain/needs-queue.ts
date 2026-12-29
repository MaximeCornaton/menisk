import type { NormalLine } from "./command-line.ts";
import { describesNothing } from "./default-rules.ts";
import type { Estimate } from "./estimate.ts";
import { hears } from "./heard.ts";
import type { Lane } from "./queue.ts";
import { isRefused, type Rule } from "./rule.ts";

/**
 * Why an agent is not told of a command: the hook does not look at such a line, nothing says it needs much, it needs
 * little enough to run at once, or a deny or ask rule of the person may speak of it.
 */
export type Silence = "unread" | "unmeasured" | "small" | "ruled";

/**
 * The one answer to "is the agent told to queue this command": undefined when it is, too large to run outside of the
 * queue or not to be run at all, else why not. The hook asks it, and `explain` says it.
 */
export function silenceOf({
  line,
  own,
  rule,
  estimate: { from },
  lane,
  ruled,
}: {
  line: NormalLine;
  /** The rules of the person in `rules.json`: they make the hook look at programs it does not know. */
  own: readonly Rule[];
  rule: Rule;
  estimate: Estimate;
  lane: Lane;
  /** Whether a deny or ask rule of the person may speak of it. Asked last: it reads their files. */
  ruled: () => boolean;
}): Silence | undefined {
  if (!hears(line, own)) return "unread";
  if (isRefused(rule, false)) return undefined;
  // The cost of a command no rule describes is a precaution. Only its own runs or its kind say what it needs.
  if (describesNothing(rule) && from === "default") return "unmeasured";
  if (lane !== "large") return "small";
  return ruled() ? "ruled" : undefined;
}
