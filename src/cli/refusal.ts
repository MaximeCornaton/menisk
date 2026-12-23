import { KeyError } from "../adapters/key-error.ts";
import { readCapacity } from "../adapters/machine.ts";
import { type HeavyCommand, heavyCommands, type Started } from "../app/heavy-commands.ts";
import type { Digest } from "../domain/digest.ts";
import { NO_PAST } from "../domain/estimate.ts";
import { isRefused } from "../domain/rule.ts";
import { machineDigest } from "./machine-digest.ts";
import { machineRules } from "./machine-rules.ts";
import { pastRuns } from "./past-runs.ts";
import { processActs } from "./process-acts.ts";
import { v } from "./terminal/blocks.ts";
import { forAgent } from "./terminal/terminal.ts";

/** Enough to recognise a command its caller has just written. */
const SHOWN = 60;

/** Hides each value the same way: without the key there is no digest to tell values apart, and no history to look for. */
const UNKEYED: Digest = () => "unkeyed";

/**
 * What an agent must do of the commands the queue must run, undefined when there is none. Without a key to name the
 * commands that hold a secret, a line is judged as if it had never run (cold), and the reason says so: it is never let
 * through unjudged because of the key.
 */
export async function refusalOf(commands: readonly Started[]): Promise<string | undefined> {
  const { rules, caller } = machineRules();
  const capacity = readCapacity();
  const say = (heavy: readonly HeavyCommand[]) =>
    heavy.map((command) => render(command, caller)).join("\n");
  try {
    const heavy = await processActs().run("hook", (act) =>
      heavyCommands(commands, rules, pastRuns(act), capacity, machineDigest()),
    );
    return say(heavy) || undefined;
  } catch (error) {
    if (!(error instanceof KeyError)) throw error;
    const cold = say(await heavyCommands(commands, rules, () => NO_PAST, capacity, UNKEYED));
    return cold ? `${cold}\n${forAgent(`judged without history: ${error.message}`)}` : undefined;
  }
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
