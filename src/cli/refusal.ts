import type { KeyError } from "../adapters/key-error.ts";
import { readCapacity } from "../adapters/machine.ts";
import { type HeavyCommand, heavyCommands, type Started } from "../app/heavy-commands.ts";
import { runsInside } from "../app/job-mark.ts";
import { markOf } from "../domain/job-mark.ts";
import { isRefused } from "../domain/rule.ts";
import { machineReadingDigest } from "./machine-digest.ts";
import { machineRules } from "./machine-rules.ts";
import { jobHolders, pastRuns } from "./past-runs.ts";
import { processActs } from "./process-acts.ts";
import { v } from "./terminal/blocks.ts";
import { forAgent } from "./terminal/terminal.ts";

/** Enough to recognise a command its caller has just written. */
const SHOWN = 60;

/**
 * What an agent must do of the commands the queue must run, undefined when there is none. With a damaged key, a command
 * that holds a hidden value cannot be told in the history: it is judged as if it had never run, and the reason says so. It is
 * never let through unjudged because of the key, and the other commands of the line keep their history.
 */
export async function refusalOf(commands: readonly Started[]): Promise<string | undefined> {
  const { rules, caller } = machineRules();
  const capacity = readCapacity();
  const damage: KeyError[] = [];
  const digest = machineReadingDigest((error) => damage.push(error));
  const acts = await processActs("hook");
  const heavy = await acts.run("hook", (act) =>
    // What a job starts is already under the queue.
    runsInside(markOf(process.env), jobHolders(act))
      ? []
      : heavyCommands(commands, rules, pastRuns(act), capacity, digest),
  );
  if (heavy.length === 0) return undefined;
  const reason = heavy.map((command) => render(command, caller)).join("\n");
  const [damaged] = damage;
  if (!damaged) return reason;
  return `${reason}\n${forAgent(`a command with a hidden value is judged without history: ${damaged.message}`)}`;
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
