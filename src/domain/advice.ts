/**
 * What an agent is told of a command, and in which order the answers come: decided here and nowhere else. The hook and
 * `explain` ask it, then each says it in its own words.
 */
import type { NormalLine } from "./command-line.ts";
import { describesNothing } from "./default-rules.ts";
import type { Estimate } from "./estimate.ts";
import { hears } from "./heard.ts";
import { type Limits, worthQueuing } from "./machine.ts";
import type { Refusal } from "./person-rules.ts";
import { isBehind } from "./queued-form.ts";
import { isRefused, type Rule } from "./rule.ts";

/**
 * Why an agent is not told of a command, a rule of the person apart: it is already behind the caller, the hook does not
 * look at such a line, nothing says it needs much, it needs little enough to run at once, or it runs inside a job.
 */
export type Silence = "behind" | "unread" | "unmeasured" | "light" | "inside";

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

/** What the queue knows of a command. Telling it looks at the folder with git and reads the database. */
interface Judged {
  rule: Rule;
  estimate: Estimate;
  limits: Pick<Limits, "queueFrom">;
}

interface Command {
  line: NormalLine;
  /** The rules of the person in `rules.json`: they make the hook look at programs it does not know. */
  own: readonly Rule[];
  /** What an agent puts before a command to queue it. */
  caller: string;
  /** A deny or ask rule of the person that may speak of it. Asked only when needed: it reads their files. */
  ruledBy: () => Refusal | undefined;
  /** Whether it runs inside a job. Asked only of a line the hook looks at. */
  inside: () => boolean;
  /** Asked only of a command that no earlier answer silences: the others start no process, and leave the queue alone. */
  judged: () => Judged | Promise<Judged>;
}

/**
 * Queued forms that go around a rule of the person are answered alone: the rest of their line is judged when it is
 * written again.
 */
export const answeredAlone = (around: readonly unknown[]): boolean => around.length > 0;

/**
 * For a queued form that a rule of the person may speak of, `rule` being that of what it queues. A rule of Menisk is
 * answered first: writing the command plain would only be met by it.
 */
export const adviceOfAround = (ruledBy: Refusal, rule: Rule): Advice =>
  isRefused(rule, false) ? { kind: "refused", rule } : { kind: "write-plain", ruledBy };

/** For any other command. */
export async function adviceOf({
  line,
  own,
  caller,
  ruledBy,
  inside,
  judged: judge,
}: Command): Promise<Advice> {
  // A silence gives way to a deny or ask rule of the person that may speak of the command.
  const silent = (silence: Silence): Advice =>
    untold(() => {
      const speaking = ruledBy();
      return speaking ? { kind: "left-to-rule", ruledBy: speaking } : { kind: "silent", silence };
    });
  if (isBehind(line.raw, caller)) return silent("behind");
  if (!hears(line, own)) return silent("unread");
  // Inside a job nothing is told, whatever the rest says.
  if (inside()) return untold(() => ({ kind: "silent", silence: "inside" }));
  const judged = await judge();
  const { rule } = judged;
  const refused = isRefused(rule, false);
  const silence = refused ? undefined : silenceOfSize(judged);
  if (silence) return silent(silence);
  // Never says how to queue a command a rule of the person may speak of: that would be the way around it.
  const speaking = refused ? undefined : ruledBy();
  if (speaking) return untold(() => ({ kind: "left-to-rule", ruledBy: speaking }));
  return refused ? { kind: "refused", rule } : { kind: "queue", cost: judged.estimate.cost };
}

const untold = (why: () => Untold): Advice => ({ kind: "untold", why });

/**
 * Whether the queue knows nothing of a command: no rule describes it and nothing like it was measured. Its cost is then
 * a precaution, and says nothing of what it needs.
 */
export const knowsNothing = ({ rule, estimate }: Pick<Judged, "rule" | "estimate">): boolean =>
  describesNothing(rule) && estimate.from === "default";

/** Why a command needs no place in the queue: undefined when it is worth queuing. */
function silenceOfSize(judged: Judged): Silence | undefined {
  // Only its own runs or its kind say what a command no rule describes needs.
  if (knowsNothing(judged)) return "unmeasured";
  return worthQueuing(judged.estimate.cost, judged.limits) ? undefined : "light";
}
