import type { KeyError } from "../adapters/key-error.ts";
import { readLimits } from "../adapters/machine.ts";
import {
  type Around,
  aroundRules,
  type HeavyCommand,
  heavyCommands,
  type Started,
} from "../app/heavy-commands.ts";
import type { RefusalsOn } from "../app/refusals-on.ts";
import type { NormalLine } from "../domain/command-line.ts";
import { isBehind, QUEUE_COMMAND } from "../domain/queued-form.ts";
import { isRefused, type Rule } from "../domain/rule.ts";
import { machineReadingDigest } from "./machine-digest.ts";
import { machineRules } from "./machine-rules.ts";
import { pastRuns } from "./past-runs.ts";
import { processActs } from "./process-acts.ts";
import { v } from "./terminal/blocks.ts";
import { forAgent } from "./terminal/terminal.ts";

/** Enough to recognise a command its caller has just written. */
const SHOWN = 60;

/**
 * Each agent refuses a shell call whole: the light commands beside the refused one did not run either, and an agent
 * that counts on them finds their files missing at its next call.
 */
const NOTHING_RAN = "Nothing of this call ran.";

/**
 * What an agent must do of the commands of a call, undefined when there is nothing. A queued form that goes around a
 * rule of the person is answered alone: what the queue must run asks the file of the queue, which may be busy or
 * damaged, and a refusal that is known never depends on it. The rest of the line is judged when it is written again.
 */
export async function refusalOf(
  direct: readonly Started[],
  around: readonly (Started & { runs: NormalLine })[],
  person: RefusalsOn,
): Promise<string | undefined> {
  const { rules, caller } = machineRules();
  const reason =
    around.length > 0
      ? (await aroundRules(around, rules)).map(renderAround)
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
  // A line that is already behind the caller is never judged.
  const unqueued = commands.filter(({ line }) => !isBehind(line.raw, caller));
  const limits = readLimits();
  const damage: KeyError[] = [];
  const digest = machineReadingDigest((error) => damage.push(error));
  const acts = await processActs("hook");
  const heavy = await acts.run("hook", (act) =>
    heavyCommands(unqueued, rules, pastRuns(act), limits, digest, person),
  );
  if (heavy.length === 0) return [];
  const reason = heavy.map((command) => render(command, caller));
  const [damaged] = damage;
  if (damaged)
    reason.push(
      forAgent(`a command with a hidden value is judged without history: ${damaged.message}`),
    );
  return reason;
}

const shortened = ({ raw }: NormalLine): string => {
  const written = raw.join(" ");
  return written.length > SHOWN ? `${written.slice(0, SHOWN)}...` : written;
};

const renderRefused = (line: NormalLine, { why }: Rule): string =>
  forAgent(["`", v.command(shortened(line)), `\` is refused: ${why}`]);

const renderAround = ({ line, refusal }: Around): string =>
  refusal
    ? renderRefused(line, refusal)
    : forAgent([
        "`",
        v.command(shortened(line)),
        `\` may go around a deny or ask rule of yours: write it without ${QUEUE_COMMAND}`,
      ]);

/** Paid in tokens each time an agent reads it. */
function render({ line, rule, estimate }: HeavyCommand, caller: string): string {
  if (isRefused(rule, false)) return renderRefused(line, rule);
  return forAgent([
    "`",
    v.command(shortened(line)),
    "` needs ",
    v.size(estimate.cost),
    `: put ${caller} before it`,
  ]);
}
