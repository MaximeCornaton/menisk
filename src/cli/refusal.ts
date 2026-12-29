import type { KeyError } from "../adapters/key-error.ts";
import { readLimits } from "../adapters/machine.ts";
import { type HeavyCommand, heavyCommands, type Started } from "../app/heavy-commands.ts";
import { isRefused } from "../domain/rule.ts";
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
 * What an agent must do of the commands the queue must run, undefined when there is none. With a damaged key, a command
 * that holds a hidden value cannot be told in the history: it is judged as if it had never run, and the reason says so. It is
 * never let through unjudged because of the key, and the other commands of the line keep their history.
 */
export async function refusalOf(commands: readonly Started[]): Promise<string | undefined> {
  const { rules, caller } = machineRules();
  // A line that is already behind the caller is never judged.
  const unqueued = commands.filter(({ line }) => !line.raw.join(" ").startsWith(`${caller} `));
  const limits = readLimits();
  const damage: KeyError[] = [];
  const digest = machineReadingDigest((error) => damage.push(error));
  const acts = await processActs("hook");
  const heavy = await acts.run("hook", (act) =>
    heavyCommands(unqueued, rules, pastRuns(act), limits, digest),
  );
  if (heavy.length === 0) return undefined;
  const reason = heavy.map((command) => render(command, caller));
  const [damaged] = damage;
  if (damaged)
    reason.push(
      forAgent(`a command with a hidden value is judged without history: ${damaged.message}`),
    );
  return [...reason, forAgent(NOTHING_RAN)].join("\n");
}

/** Paid in tokens each time an agent reads it. */
function render({ line: { raw }, rule, estimate }: HeavyCommand, caller: string): string {
  const written = raw.join(" ");
  const command = written.length > SHOWN ? `${written.slice(0, SHOWN)}...` : written;
  if (isRefused(rule, false))
    return forAgent(["`", v.command(command), `\` is refused: ${rule.why}`]);
  return forAgent([
    "`",
    v.command(command),
    "` needs ",
    v.size(estimate.cost),
    `: put ${caller} before it`,
  ]);
}
