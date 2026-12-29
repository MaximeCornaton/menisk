import { readFolder } from "../adapters/git.ts";
import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import type { Past } from "../domain/estimate.ts";
import type { Limits } from "../domain/machine.ts";
import type { Asked } from "../domain/person-rules.ts";
import { isRefused, type Rule } from "../domain/rule.ts";
import { type Explanation, explainCommand } from "./explain-command.ts";
import { type FolderReads, judgedCommand } from "./known-command.ts";
import type { RefusalsOn } from "./refusals-on.ts";

/** A line that the hook read, and the folder it starts in: undefined when a `cd` to a word the shell computes hides it. */
export interface Started {
  line: NormalLine;
  folder: string | undefined;
  /** What the rules of the person are asked about. */
  asked: Asked;
}

export interface HeavyCommand extends Explanation {
  line: NormalLine;
}

/** In place of a folder that cannot be told: no repository, no history, and no word names a folder. */
const NOWHERE = "/";

/** One look at each folder, however many commands of a line start there: each look starts a git. */
export function lookingOnce(read: FolderReads = readFolder): FolderReads {
  const looks = new Map<string, ReturnType<FolderReads>>();
  return (path) => {
    const look = looks.get(path) ?? read(path);
    looks.set(path, look);
    return look;
  };
}

/** Those the agent is told of, among commands that are about to run outside of the queue. */
export async function heavyCommands(
  commands: readonly Started[],
  rules: readonly Rule[],
  pastOf: (task: string) => Past,
  limits: Limits,
  digest: Digest,
  person: RefusalsOn,
  read: FolderReads = readFolder,
): Promise<HeavyCommand[]> {
  const once = lookingOnce(read);
  const explained: HeavyCommand[] = [];
  // One command after the other, so that no more than one git is alive, whatever the line holds.
  for (const { line, asked, folder = NOWHERE } of commands) {
    const ruled = () => person.speakOf(asked) !== undefined;
    const explanation = await explainCommand(
      line,
      folder,
      rules,
      pastOf,
      limits,
      digest,
      ruled,
      once,
    );
    explained.push({ ...explanation, line });
  }
  return explained.filter(({ silence }) => silence === undefined);
}

/** A queued form that a rule of the person may speak of, and the rule of Menisk that refuses what it runs, if one does. */
export interface Around {
  line: NormalLine;
  refusal: Rule | undefined;
}

/** A rule of Menisk is answered first: writing the command plain would only be met by it. */
export async function aroundRules(
  queued: readonly (Started & { runs: NormalLine })[],
  rules: readonly Rule[],
  read: FolderReads = readFolder,
): Promise<Around[]> {
  const once = lookingOnce(read);
  const around: Around[] = [];
  // One command after the other, as above.
  for (const { line, runs, folder = NOWHERE } of queued) {
    const { rule } = await judgedCommand(runs, folder, rules, once);
    around.push({ line, refusal: isRefused(rule, false) ? rule : undefined });
  }
  return around;
}
