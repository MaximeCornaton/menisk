import { currentFolder } from "../adapters/folder.ts";
import { readLimits } from "../adapters/machine.ts";
import { insideJob } from "../app/job-mark.ts";
import { type Explained, explainLine } from "../app/line-advice.ts";
import { queueJudge } from "../app/line-judge.ts";
import { commandsOf } from "../app/line-of.ts";
import type { QueueReads } from "../app/queue-view.ts";
import { type RefusalsOn, refusalsOn } from "../app/refusals-on.ts";
import { knowsNothing, type Silence } from "../domain/advice.ts";
import type { Estimate } from "../domain/estimate.ts";
import { QUEUE_COMMAND } from "../domain/queued-form.ts";
import type { Location } from "../domain/task.ts";
import { quoted } from "../domain/words.ts";
import { splitCommand } from "./arguments.ts";
import type { HelpEntry } from "./help-entry.ts";
import { machineReadingDigest } from "./machine-digest.ts";
import { callerOf, machineRules, rulesFile } from "./machine-rules.ts";
import { pastRuns } from "./past-runs.ts";
import { processActs } from "./process-acts.ts";
import { foldersWords, ruleWords, unreadBlocks } from "./refusal-words.ts";
import { noRuleNotice } from "./rules-notice.ts";
import { b, type Doc, type Fact, type Inline, type Report, v } from "./terminal/blocks.ts";
import { UsageError } from "./usage-error.ts";

export const EXPLAIN_HELP: HelpEntry = {
  name: "explain",
  about:
    "What the queue knows of a command: its class, the memory it needs, its lane. One argument is read as a shell line. Runs nothing.",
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
      inside: () => insideJob(process.env),
      pastOf: pastRuns(act),
      limits: readLimits(),
      digest: machineReadingDigest((damaged) => {
        throw damaged;
      }),
    }),
  );
}

/** The whole of what `explain` says of a line: what the queue would do of its commands, then what to know of the rules. */
export async function explainReport(
  command: string[],
  {
    path,
    pastOf,
    limits,
    digest,
    person,
    inside,
    file = rulesFile(),
  }: QueueReads & {
    path: string;
    person: RefusalsOn;
    /** Whether whoever asks runs inside a job. */
    inside: () => boolean;
    file?: string;
  },
): Promise<Report> {
  const machine = await machineRules(file);
  const caller = callerOf(machine);
  const line = shellLine(command);
  const explained = await explainLine(
    commandsOf(line, path),
    queueJudge(machine.rules, { pastOf, limits, digest }),
    { caller, person, inside },
  );
  const said = { caller, folders: person.folders, ownRules: machine.rules.length > 0 };
  const notice = noRuleNotice(machine, file);
  return {
    doc: [
      ...(explained.length > 0
        ? explained.flatMap((one) => explainDoc(one.line.raw.join(" "), one, said))
        : [noCommand(line)]),
      ...unreadBlocks(person.unread()),
      ...(notice ? [notice] : []),
    ],
  };
}

/** The shell line the agent would run: one argument is that line itself, several are its words. */
function shellLine(words: readonly string[]): string {
  const [first = "", ...others] = words;
  return others.length === 0 ? first : words.map(quoted).join(" ");
}

/** What is said of a line the hook reads nothing in. */
const noCommand = (line: string) =>
  b.summary([
    "Your agent is not told to queue ",
    v.command(line),
    ": its hook reads no command in this line (it cannot be read, as with a quote left open, or it starts no program).",
  ]);

const REFUSALS = {
  always: "refused",
  "unless-allowed": "refused, unless --allow-refused",
};

/** What is said of a command, however its line was given. */
type Explanation = Omit<Explained, "line">;

/** What `explain` says of a command beside what the queue knows of it. */
interface Said {
  /** What an agent puts before a command to queue it. */
  caller: string;
  /** The folders whose rules were read. */
  folders: readonly string[];
  /** Whether the person wrote rules for the queue. */
  ownRules: boolean;
}

/** The only way to queue a command the hook says nothing of. */
const onlyQueued = (line: string, caller: string): Inline => [
  ". Only ",
  v.command(`${caller} ${line}`),
  " would queue it.",
];

/** Why an agent is not told of a command, said after its name. */
const SILENCES: Record<Silence, (line: string, caller: string) => Inline> = {
  behind: (_, caller) => ["it is already written behind ", v.command(caller), "."],
  unread: (line, caller) => [
    "its hook does not look at this line (a program it does not know, a shell, another folder, or nothing heavy in it that would end by itself)",
    ...onlyQueued(line, caller),
  ],
  unmeasured: (line, caller) => [
    "no rule describes it, and it has not been measured large",
    ...onlyQueued(line, caller),
  ],
  small: (line, caller) => ["it needs little enough to run at once", ...onlyQueued(line, caller)],
  inside: () => ["it runs inside a job of Menisk, in the place of that job."],
};

/** The answer, and whether a rule of the person gave it. */
interface Verdict {
  said: Inline;
  byPerson: boolean;
}

/** The answer first: what the agent is told of the command, as the hook tells it. */
function verdict(line: string, { advice, lane }: Explanation, caller: string): Verdict {
  switch (advice.kind) {
    case "refused":
      return {
        said: ["Your agent is told that ", v.command(line), " is refused."],
        byPerson: false,
      };
    case "write-plain":
      return {
        said: [
          "Your agent is told that ",
          v.command(line),
          " may go around your ",
          ...ruleWords(advice.ruledBy),
          `, and to write it without ${QUEUE_COMMAND}.`,
        ],
        byPerson: true,
      };
    case "queue":
      return {
        said: [
          "Your agent is told to queue ",
          v.command(line),
          `: it goes to the ${lane} jobs and needs about `,
          v.size(advice.cost),
          ".",
        ],
        byPerson: false,
      };
    case "untold": {
      const why = advice.why();
      return {
        said: [
          "Your agent is not told to queue ",
          v.command(line),
          ": ",
          ...(why.kind === "silent"
            ? SILENCES[why.silence](line, caller)
            : [
                "your ",
                ...ruleWords(why.ruledBy),
                " may speak of it, so it is left to that rule.",
              ]),
        ],
        byPerson: why.kind === "left-to-rule",
      };
    }
  }
}

/** Where an estimate comes from, said after its size: every source has its words. */
const SOURCES: Record<Estimate["from"], string> = {
  given: ", as asked",
  measured: ", the highest of its last runs here",
  alike: ", measured on commands like it",
  default: ", from its rule: not measured enough yet",
};

/** The folder as a rule with `folder` reads it: empty at the top, said in words. */
function folderText({ repository, folder }: Location): string {
  if (repository === undefined) return "outside a repository";
  return folder === "" ? "the top of the repository" : folder;
}

/**
 * What the queue knows of a command. When it knows nothing the answer says all there is, and the folder, which a rule
 * the person wrote may have been compared with in vain.
 */
function knownFacts(explanation: Explanation, ownRules: boolean): Fact[] {
  const { rule, location, estimate, lane, keepsPass } = explanation;
  const folder = { label: "folder", text: [folderText(location)] };
  if (knowsNothing(explanation)) return ownRules ? [folder] : [];
  return [
    { label: "class", text: [rule.class] },
    { label: "why", text: [rule.why] },
    folder,
    { label: "memory", text: ["about ", v.size(estimate.cost), SOURCES[estimate.from]] },
    { label: "lane", text: [`${lane} jobs`] },
    { label: "limit", text: [v.minutes(rule.timeout)] },
    { label: "pass", text: [keepsPass ? "kept, not run again on the same content" : "not kept"] },
    ...(rule.refused ? [{ label: "refusal", text: [REFUSALS[rule.refused]] }] : []),
  ];
}

export function explainDoc(line: string, explanation: Explanation, said: Said): Doc {
  const { said: answer, byPerson } = verdict(line, explanation, said.caller);
  const known = knownFacts(explanation, said.ownRules);
  // The folders read stand under what is known, and under the answer of a rule that was read in one of them.
  const facts =
    known.length > 0 || byPerson
      ? [...known, { label: "rules read", text: foldersWords(said.folders) }]
      : [];
  return [b.summary(answer), ...(facts.length > 0 ? [b.facts(facts)] : [])];
}
