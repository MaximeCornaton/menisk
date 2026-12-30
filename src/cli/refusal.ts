import type { KeyError } from "../adapters/key-error.ts";
import { readLimits } from "../adapters/machine.ts";
import type { MachineRules } from "../adapters/rules-file.ts";
import { insideJob } from "../app/job-mark.ts";
import { type Advised, adviceOnDirect, adviceOnQueued } from "../app/line-advice.ts";
import { lineJudge, queueJudge } from "../app/line-judge.ts";
import type { Around, Started } from "../app/line-of.ts";
import type { RefusalsOn } from "../app/refusals-on.ts";
import { answeredAlone } from "../domain/advice.ts";
import type { NormalLine } from "../domain/command-line.ts";
import { QUEUE_COMMAND } from "../domain/queued-form.ts";
import type { Rule } from "../domain/rule.ts";
import { machineReadingDigest } from "./machine-digest.ts";
import { callerOf } from "./machine-rules.ts";
import { pastRuns } from "./past-runs.ts";
import { processActs } from "./process-acts.ts";
import { forAgent } from "./terminal/agent-line.ts";
import { v } from "./terminal/blocks.ts";

/** Enough to recognise a command its caller has just written. */
const SHOWN = 60;

/**
 * Each agent refuses a shell call whole: the light commands beside the refused one did not run either, and an agent
 * that counts on them finds their files missing at its next call.
 */
const NOTHING_RAN = "Nothing of this call ran.";

/**
 * What an agent must do of the commands of a call, undefined when there is nothing. What the queue must run asks the
 * file of the queue, which may be busy or damaged: a queued form that goes around a rule is answered without it, so
 * that a refusal that is known never depends on it.
 */
export async function refusalOf(
  direct: readonly Started[],
  around: readonly Around[],
  person: RefusalsOn,
  machine: MachineRules,
): Promise<string | undefined> {
  const { rules } = machine;
  const caller = callerOf(machine);
  const reason = answeredAlone(around)
    ? (await adviceOnQueued(around, lineJudge(rules))).flatMap((one) => render(one, caller))
    : await toQueue(direct, rules, caller, person);
  return reason.length === 0 ? undefined : [...reason, forAgent(NOTHING_RAN)].join("\n");
}

/**
 * With a damaged key, a command that holds a hidden value cannot be told in the history: it is judged as if it had never
 * run, and the reason says so. It is never let through unjudged because of the key, and the other commands of the line
 * keep their history.
 */
async function toQueue(
  commands: readonly Started[],
  rules: readonly Rule[],
  caller: string,
  person: RefusalsOn,
): Promise<string[]> {
  const limits = readLimits();
  const damage: KeyError[] = [];
  const digest = machineReadingDigest((error) => damage.push(error));
  const acts = await processActs("hook");
  const inside = () => insideJob(process.env);
  const advised = await acts.run("hook", (act) =>
    adviceOnDirect(commands, queueJudge(rules, { pastOf: pastRuns(act), limits, digest }), {
      caller,
      person,
      inside,
    }),
  );
  const reason = advised.flatMap((one) => render(one, caller));
  const [damaged] = damage;
  if (damaged && reason.length > 0)
    reason.push(
      forAgent(`a command with a hidden value is judged without history: ${damaged.message}`),
    );
  return reason;
}

const shortened = ({ raw }: NormalLine): string => {
  const written = raw.join(" ");
  return written.length > SHOWN ? `${written.slice(0, SHOWN)}...` : written;
};

/** The hook's words for an advice, none for a command it says nothing of. Paid in tokens each time it is read. */
function render({ line, advice }: Advised, caller: string): string[] {
  const named = ["`", v.command(shortened(line))];
  switch (advice.kind) {
    case "refused":
      return [forAgent([...named, `\` is refused: ${advice.rule.why}`])];
    case "write-plain":
      return [
        forAgent([
          ...named,
          `\` may go around a deny or ask rule of yours: write it without ${QUEUE_COMMAND}`,
        ]),
      ];
    case "queue":
      return [forAgent([...named, "` needs ", v.size(advice.cost), `: put ${caller} before it`])];
    case "untold":
      return [];
  }
}
