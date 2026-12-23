import { readCapacity } from "../adapters/machine.ts";
import { type HeavyCommand, heavyCommands } from "../app/heavy-commands.ts";
import { isRefused } from "../domain/rule.ts";
import type { SimpleCommand } from "../domain/shell-line.ts";
import { machineRules } from "./machine-rules.ts";
import { HOOK_WAIT, pastRuns } from "./past-runs.ts";
import { v } from "./terminal/blocks.ts";
import { forAgent } from "./terminal/terminal.ts";

/** Enough to recognise a command its caller has just written. */
const SHOWN = 60;

/** What an agent must do of the commands the queue must run, undefined when there is none. */
export async function refusalOf(commands: readonly SimpleCommand[]): Promise<string | undefined> {
  const { rules, caller } = machineRules();
  const heavy = await heavyCommands(commands, rules, pastRuns(HOOK_WAIT), readCapacity());
  return heavy.map((command) => render(command, caller)).join("\n") || undefined;
}

/** Paid in tokens each time an agent reads it. */
function render({ words, rule, estimate }: HeavyCommand, caller: string): string {
  const line = words.join(" ");
  const command = line.length > SHOWN ? `${line.slice(0, SHOWN)}...` : line;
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
