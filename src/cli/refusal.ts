import { readCapacity } from "../adapters/machine.ts";
import { readRuns } from "../adapters/queue-store.ts";
import { type HeavyCommand, heavyCommands } from "../app/heavy-commands.ts";
import { isRefused } from "../domain/rule.ts";
import type { SimpleCommand } from "../domain/shell-line.ts";
import { machineRules } from "./machine-rules.ts";
import { meniskFile } from "./menisk-file.ts";
import { size } from "./terminal/values.ts";

/** Enough to recognise a command its caller has just written. */
const SHOWN = 60;

/** What an agent must do of the commands the queue must run, undefined when there is none. */
export async function refusalOf(commands: readonly SimpleCommand[]): Promise<string | undefined> {
  const { rules, caller } = machineRules();
  const runsOf = (task: string) => readRuns(meniskFile("queue.db"), task);
  const heavy = await heavyCommands(commands, rules, runsOf, readCapacity());
  return heavy.map((command) => render(command, caller)).join("\n") || undefined;
}

/** Paid in tokens each time an agent reads it. */
function render({ words, rule, estimate }: HeavyCommand, caller: string): string {
  const line = words.join(" ");
  const command = line.length > SHOWN ? `${line.slice(0, SHOWN)}...` : line;
  if (isRefused(rule, false)) return `\`${command}\` is refused: ${rule.why}`;
  return `\`${command}\` needs ${size(estimate.cost, "person")}: put ${caller} before it`;
}
