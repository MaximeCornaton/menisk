/**
 * What an agent is told of a command, and in which order the answers come: decided here and nowhere else. The hook and
 * `explain` ask `adviceOf`, then each says it in its own words.
 */
import type { NormalLine } from "./command-line.ts";
import { describesNothing } from "./default-rules.ts";
import type { Estimate } from "./estimate.ts";
import { hears } from "./heard.ts";
import type { Refusal } from "./person-rules.ts";
import type { Lane } from "./queue.ts";
import { isBehind } from "./queued-form.ts";
import { isRefused, type Rule } from "./rule.ts";

/**
 * Why an agent is not told of a command, a rule of the person apart: it is already behind the caller, the hook does not
 * look at such a line, nothing says it needs much, it needs little enough to run at once, or it runs inside a job.
 */
export type Silence = "behind" | "unread" | "unmeasured" | "small" | "inside";

/** A deny or ask rule of the person that may speak of a command is said before any other reason. */
export type Untold =
  { kind: "left-to-rule"; ruledBy: Refusal } | { kind: "silent"; silence: Silence };

export type Advice =
  /** A rule of Menisk refuses it. */
  | { kind: "refused"; rule: Rule }
  /** A queued form that may go around a deny or ask rule of the person. */
  | { kind: "write-plain"; ruledBy: Refusal }
  /** To be queued, `cost` GB. */
  | { kind: "queue"; cost: number }
  /** Its reason is asked only by whoever says it: telling it may read the files of the person. */
  | { kind: "untold"; why: () => Untold };

/** A queued form that a rule of the person may speak of: `rule` is that of what it queues. */
interface QueuedAround {
  around: Refusal;
  rule: Rule;
}

/** Any other command, with what the queue knows of it. */
interface Direct {
  around?: undefined;
  line: NormalLine;
  /** The rules of the person in `rules.json`: they make the hook look at programs it does not know. */
  own: readonly Rule[];
  /** What an agent puts before a command to queue it. */
  caller: string;
  rule: Rule;
  estimate: Estimate;
  lane: Lane;
  /** A deny or ask rule of the person that may speak of it. Asked only when needed: it reads their files. */
  ruledBy: () => Refusal | undefined;
  /** Whether it runs inside a job. Asked last, and only of a command that would otherwise be told. */
  inside: () => boolean;
}

export function adviceOf(command: QueuedAround | Direct): Advice {
  const { rule } = command;
  // A rule of Menisk is answered first: writing the command plain would only be met by it.
  if (command.around) {
    return isRefused(rule, false)
      ? { kind: "refused", rule }
      : { kind: "write-plain", ruledBy: command.around };
  }
  const { ruledBy, inside } = command;
  const silence = silenceOf(command);
  if (silence) {
    return untold(() => {
      const speaking = ruledBy();
      return speaking ? { kind: "left-to-rule", ruledBy: speaking } : { kind: "silent", silence };
    });
  }
  const refused = isRefused(rule, false);
  // Never says how to queue a command a rule of the person may speak of: that would be the way around it.
  const speaking = refused ? undefined : ruledBy();
  if (speaking) return untold(() => ({ kind: "left-to-rule", ruledBy: speaking }));
  if (inside()) return untold(() => ({ kind: "silent", silence: "inside" }));
  return refused ? { kind: "refused", rule } : { kind: "queue", cost: command.estimate.cost };
}

const untold = (why: () => Untold): Advice => ({ kind: "untold", why });

/** What the command itself says of why it is not told: undefined when it is too large, or not to be run at all. */
function silenceOf({ line, own, caller, rule, estimate, lane }: Direct): Silence | undefined {
  if (isBehind(line.raw, caller)) return "behind";
  if (!hears(line, own)) return "unread";
  if (isRefused(rule, false)) return undefined;
  // The cost of a command no rule describes is a precaution. Only its own runs or its kind say what it needs.
  if (describesNothing(rule) && estimate.from === "default") return "unmeasured";
  return lane === "large" ? undefined : "small";
}
