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

/** What the queue knows of a command. Telling it looks at the folder with git and reads the database. */
interface Judged {
  rule: Rule;
  estimate: Estimate;
  lane: Lane;
}

/** Any other command. */
interface Direct {
  around?: undefined;
  line: NormalLine;
  /** The rules of the person in `rules.json`: they make the hook look at programs it does not know. */
  own: readonly Rule[];
  /** What an agent puts before a command to queue it. */
  caller: string;
  /** A deny or ask rule of the person that may speak of it. Asked only when needed: it reads their files. */
  ruledBy: () => Refusal | undefined;
  /** Whether it runs inside a job. Asked only of a line the hook looks at. */
  inside: () => boolean;
  /** Asked only of a command that no earlier answer silences: nothing is started or read for the others. */
  judged: () => Judged | Promise<Judged>;
}

export async function adviceOf(command: QueuedAround | Direct): Promise<Advice> {
  // A rule of Menisk is answered first: writing the command plain would only be met by it.
  if (command.around) {
    return isRefused(command.rule, false)
      ? { kind: "refused", rule: command.rule }
      : { kind: "write-plain", ruledBy: command.around };
  }
  const { line, own, caller, ruledBy, inside } = command;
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
  const judged = await command.judged();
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

/** Why a command needs no place in the queue: undefined when it is large. */
function silenceOfSize({ rule, estimate, lane }: Judged): Silence | undefined {
  // The cost of a command no rule describes is a precaution. Only its own runs or its kind say what it needs.
  if (describesNothing(rule) && estimate.from === "default") return "unmeasured";
  return lane === "large" ? undefined : "small";
}
