import { readCapacity } from "../adapters/machine.ts";
import { QueueStore } from "../adapters/queue-store.ts";
import { type Explanation, explainCommand } from "../app/explain-command.ts";
import { splitCommand } from "./arguments.ts";
import { gigabytes } from "./format.ts";
import { machineRules, rulesNotice } from "./machine-rules.ts";
import { meniskFile } from "./menisk-file.ts";
import { UsageError } from "./usage-error.ts";

export const EXPLAIN_HELP = `menisk explain -- <command...>
  What the queue knows of a command: its class, the memory it needs, its lane. Runs nothing.`;

export async function explain(args: string[]): Promise<string> {
  const { options, command } = splitCommand(args);
  if (options.length > 0) throw new UsageError("explain takes no option");
  const store = new QueueStore(meniskFile("queue.db"));
  try {
    const runsOf = (task: string) => store.transaction(() => store.runs(task));
    const { rules } = machineRules();
    const explanation = await explainCommand(command, process.cwd(), rules, runsOf, readCapacity());
    return [render(explanation), rulesNotice()].filter(Boolean).join("\n");
  } finally {
    store.close();
  }
}

const REFUSALS = {
  always: "refused",
  "unless-allowed": "refused, unless --allow-refused",
};

export function render({ rule, estimate, lane, keepsPass }: Explanation): string {
  const source =
    estimate.from === "measured"
      ? "highest of its last runs here"
      : "from its rule, not measured enough yet";
  const lines = [
    `class     ${rule.class}`,
    `why       ${rule.why}`,
    `estimate  ${gigabytes(estimate.cost)}, ${source}`,
    `lane      ${lane}`,
    `limit     ${rule.timeout} min`,
    `pass      ${keepsPass ? "kept, not run again on the same content" : "not kept"}`,
  ];
  if (rule.refused) lines.push(`refusal   ${REFUSALS[rule.refused]}`);
  return lines.join("\n");
}
