import { currentFolder } from "../adapters/folder.ts";
import { readLimits } from "../adapters/machine.ts";
import { type Explanation, explainCommand } from "../app/explain-command.ts";
import { lineOf } from "../app/line-of.ts";
import { type RefusalsOn, refusalsOn } from "../app/refusals-on.ts";
import type { Digest } from "../domain/digest.ts";
import type { Estimate, Past } from "../domain/estimate.ts";
import type { Limits } from "../domain/machine.ts";
import type { Silence } from "../domain/needs-queue.ts";
import type { Refusal } from "../domain/person-rules.ts";
import { askedOf, QUEUE_COMMAND } from "../domain/queued-form.ts";
import { isRefused } from "../domain/rule.ts";
import { commandStart, simpleCommands } from "../domain/shell-line.ts";
import { quoted } from "../domain/words.ts";
import { splitCommand } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { machineReadingDigest } from "./machine-digest.ts";
import { machineRules, noRuleNotice, rulesFile } from "./machine-rules.ts";
import { pastRuns } from "./past-runs.ts";
import { processActs } from "./process-acts.ts";
import { foldersWords, ruleWords, unreadBlocks } from "./refusal-words.ts";
import { b, type Doc, type Inline, type Report, v } from "./terminal/blocks.ts";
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
  const path = currentFolder();
  return await acts.run("explain", (act) =>
    explainReport(command, {
      path,
      person: refusalsOn(path),
      pastOf: pastRuns(act),
      limits: readLimits(),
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
    limits,
    digest,
    person,
    file = rulesFile(),
  }: {
    path: string;
    pastOf: (task: string) => Past;
    limits: Limits;
    digest: Digest;
    person: RefusalsOn;
    file?: string;
  },
): Promise<Report> {
  const machine = machineRules(file);
  const written = command.join(" ");
  // One command, whatever its words hold: a text that names a queued form is none.
  const line = command.map(quoted).join(" ");
  const queued = askedOf(line, simpleCommands(line, path)).find(({ queued }) => queued)?.queued;
  const around = queued && person.speakOf(queued.asked);
  const ruledBy = around ?? person.speakOf({ line: written, command: written });
  const explanation = await explainCommand(
    // Read as the hook reads it: the variables before a command are not its program, and a queued form that goes
    // around a rule is judged by what it queues.
    lineOf(around ? queued.runs : command.slice(commandStart(command))),
    path,
    machine.rules,
    pastOf,
    limits,
    digest,
    () => ruledBy !== undefined,
  );
  const notice = noRuleNotice(machine, file);
  return {
    doc: [
      ...explainDoc(written, explanation, {
        caller: machine.caller,
        ruledBy,
        goesAround: around !== undefined,
        folders: person.folders,
      }),
      ...unreadBlocks(person.unread()),
      ...(notice ? [notice] : []),
    ],
  };
}

const REFUSALS = {
  always: "refused",
  "unless-allowed": "refused, unless --allow-refused",
};

/** What `explain` says of a command beside what the queue knows of it. */
interface Said {
  /** What an agent puts before a command to queue it. */
  caller: string;
  /** A deny or ask rule of the person that may speak of it. */
  ruledBy: Refusal | undefined;
  /** It is a queued form, which goes around that rule. */
  goesAround: boolean;
  /** The folders whose rules were read. */
  folders: readonly string[];
}

/** Why an agent is not told of a command, said after its name. */
const SILENCES: Record<Exclude<Silence, "ruled">, string> = {
  unread:
    "its hook does not look at this line (a program it does not know, a shell, another folder, or nothing heavy in it that would end by itself)",
  unmeasured: "no rule describes it, and it has not been measured large",
  small: "it needs little enough to run at once",
};

/** The answer first: whether the agent is told of the command, the same answer as the hook gives. */
function verdict(
  line: string,
  { rule, silence, estimate, lane }: Explanation,
  { caller, ruledBy, goesAround }: Said,
): Inline {
  const refused: Inline = ["Your agent is told that ", v.command(line), " is refused."];
  if (ruledBy && goesAround)
    return isRefused(rule, false)
      ? refused
      : [
          "Your agent is told to write ",
          v.command(line),
          ` without ${QUEUE_COMMAND}: your `,
          ...ruleWords(ruledBy),
          " may speak of it.",
        ];
  // Never says how to queue a command a rule may speak of: that would be the way around it.
  if (ruledBy && silence !== undefined)
    return [
      "Your agent is not told to queue ",
      v.command(line),
      ": your ",
      ...ruleWords(ruledBy),
      " may speak of it, so it is left to that rule.",
    ];
  if (silence && silence !== "ruled")
    return [
      "Your agent is not told to queue ",
      v.command(line),
      `: ${SILENCES[silence]}. Only `,
      v.command(`${caller} ${line}`),
      " would.",
    ];
  if (isRefused(rule, false)) return refused;
  return [
    "Your agent is told to queue ",
    v.command(line),
    `: it goes to the ${lane} jobs and needs about `,
    v.size(estimate.cost),
    ".",
  ];
}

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

export function explainDoc(line: string, explanation: Explanation, said: Said): Doc {
  const { rule, location, estimate, lane, keepsPass } = explanation;
  return [
    b.summary(verdict(line, explanation, said)),
    b.facts([
      { label: "class", text: [rule.class] },
      { label: "why", text: [rule.why] },
      { label: "folder", text: [folderText(location)] },
      { label: "memory", text: ["about ", v.size(estimate.cost), SOURCES[estimate.from]] },
      { label: "lane", text: [`${lane} jobs`] },
      { label: "limit", text: [v.minutes(rule.timeout)] },
      { label: "pass", text: [keepsPass ? "kept, not run again on the same content" : "not kept"] },
      ...(rule.refused ? [{ label: "refusal", text: [REFUSALS[rule.refused]] }] : []),
      { label: "rules read", text: foldersWords(said.folders) },
    ]),
  ];
}
