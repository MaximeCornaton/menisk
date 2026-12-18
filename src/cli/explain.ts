import { readCapacity } from "../adapters/machine.ts";
import { QueueStore } from "../adapters/queue-store.ts";
import { type Explanation, explainCommand } from "../app/explain-command.ts";
import { splitCommand } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { machineRules, rulesNotice } from "./machine-rules.ts";
import { meniskFile } from "./menisk-file.ts";
import { b, type Doc, type Report, v } from "./terminal/blocks.ts";
import { UsageError } from "./usage-error.ts";

export const EXPLAIN_HELP: HelpEntry = {
  name: "explain",
  about:
    "What the queue knows of a command: its class, the memory it needs, its lane. Runs nothing.",
  options: "-- <command...>",
};

export async function explain(args: string[]): Promise<Report> {
  const { options, command } = splitCommand(args);
  if (options.length > 0) throw new UsageError("explain takes no option");
  const store = new QueueStore(meniskFile("queue.db"));
  try {
    const runsOf = (task: string) => store.transaction(() => store.runs(task));
    const { rules } = machineRules();
    const explanation = await explainCommand(command, process.cwd(), rules, runsOf, readCapacity());
    const notice = rulesNotice();
    return { doc: [...explainDoc(command.join(" "), explanation), ...(notice ? [notice] : [])] };
  } finally {
    store.close();
  }
}

const REFUSALS = {
  always: "refused",
  "unless-allowed": "refused, unless --allow-refused",
};

export function explainDoc(line: string, { rule, estimate, lane, keepsPass }: Explanation): Doc {
  const source =
    estimate.from === "measured"
      ? ", the highest of its last runs here"
      : ", from its rule: not measured enough yet";
  return [
    b.summary([
      v.command(line),
      ` goes to the ${lane} jobs and needs about `,
      v.size(estimate.cost),
      ".",
    ]),
    b.facts([
      { label: "class", text: [rule.class] },
      { label: "why", text: [rule.why] },
      { label: "memory", text: ["about ", v.size(estimate.cost), source] },
      { label: "lane", text: [`${lane} jobs`] },
      { label: "limit", text: [v.minutes(rule.timeout)] },
      { label: "pass", text: [keepsPass ? "kept, not run again on the same content" : "not kept"] },
      ...(rule.refused ? [{ label: "refusal", text: [REFUSALS[rule.refused]] }] : []),
    ]),
  ];
}
