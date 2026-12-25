import { currentFolder } from "../adapters/folder.ts";
import { readCapacity } from "../adapters/machine.ts";
import { type Explanation, explainCommand } from "../app/explain-command.ts";
import { lineOf } from "../app/line-of.ts";
import type { Digest } from "../domain/digest.ts";
import type { Estimate, Past } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { splitCommand } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { machineReadingDigest } from "./machine-digest.ts";
import { machineRules, noRuleNotice, rulesFile } from "./machine-rules.ts";
import { pastRuns } from "./past-runs.ts";
import { processActs } from "./process-acts.ts";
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
  const acts = await processActs("explain");
  return await acts.run("explain", (act) =>
    explainReport(command, {
      path: currentFolder(),
      pastOf: pastRuns(act),
      capacity: readCapacity(),
      digest: machineReadingDigest((damaged) => {
        throw damaged;
      }),
    }),
  );
}

/** The whole of what `explain` says of a command: what the queue would do of it, then what to know of the rules. */
export async function explainReport(
  command: string[],
  {
    path,
    pastOf,
    capacity,
    digest,
    file = rulesFile(),
  }: {
    path: string;
    pastOf: (task: string) => Past;
    capacity: Capacity;
    digest: Digest;
    file?: string;
  },
): Promise<Report> {
  const machine = machineRules(file);
  const explanation = await explainCommand(
    lineOf(command),
    path,
    machine.rules,
    pastOf,
    capacity,
    digest,
  );
  const notice = noRuleNotice(machine, file);
  return { doc: [...explainDoc(command.join(" "), explanation), ...(notice ? [notice] : [])] };
}

const REFUSALS = {
  always: "refused",
  "unless-allowed": "refused, unless --allow-refused",
};

/** Where an estimate comes from, said after its size: every source has its words. */
const SOURCES: Record<Estimate["from"], string> = {
  given: ", as asked",
  measured: ", the highest of its last runs here",
  alike: ", measured on commands like it",
  default: ", from its rule: not measured enough yet",
};

/** The folder as a rule with `folder` reads it: empty at the top, said in words. */
function folderText({ repository, folder }: Explanation["location"]): string {
  if (repository === undefined) return "outside a repository";
  return folder === "" ? "the top of the repository" : folder;
}

export function explainDoc(
  line: string,
  { rule, location, estimate, lane, keepsPass }: Explanation,
): Doc {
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
      { label: "folder", text: [folderText(location)] },
      { label: "memory", text: ["about ", v.size(estimate.cost), SOURCES[estimate.from]] },
      { label: "lane", text: [`${lane} jobs`] },
      { label: "limit", text: [v.minutes(rule.timeout)] },
      { label: "pass", text: [keepsPass ? "kept, not run again on the same content" : "not kept"] },
      ...(rule.refused ? [{ label: "refusal", text: [REFUSALS[rule.refused]] }] : []),
    ]),
  ];
}
