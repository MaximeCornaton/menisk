import { readFolder } from "../adapters/git.ts";
import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import type { Past } from "../domain/estimate.ts";
import type { Limits } from "../domain/machine.ts";
import { needsQueue } from "../domain/needs-queue.ts";
import type { Rule } from "../domain/rule.ts";
import { type Explanation, explainCommand } from "./explain-command.ts";
import type { FolderReads } from "./known-command.ts";

/** A line that the hook read, and the folder it starts in: undefined when a `cd` to a word the shell computes hides it. */
export interface Started {
  line: NormalLine;
  folder: string | undefined;
}

export interface HeavyCommand extends Explanation {
  line: NormalLine;
}

/** In place of a folder that cannot be told: no repository, no history, and no word names a folder. */
const NOWHERE = "/";

/** One look at each folder, however many commands of a line start there: each look starts a git. */
function lookingOnce(read: FolderReads): FolderReads {
  const looks = new Map<string, ReturnType<FolderReads>>();
  return (path) => {
    const look = looks.get(path) ?? read(path);
    looks.set(path, look);
    return look;
  };
}

/** Those the queue must run, among direct commands that are about to run outside of it. */
export async function heavyCommands(
  commands: readonly Started[],
  rules: readonly Rule[],
  pastOf: (task: string) => Past,
  limits: Limits,
  digest: Digest,
  read: FolderReads = readFolder,
): Promise<HeavyCommand[]> {
  const once = lookingOnce(read);
  const explained: HeavyCommand[] = [];
  // One command after the other, so that no more than one git is alive, whatever the line holds.
  for (const { line, folder = NOWHERE } of commands) {
    const explanation = await explainCommand(line, folder, rules, pastOf, limits, digest, once);
    explained.push({ ...explanation, line });
  }
  return explained.filter(({ rule, estimate, lane }) => needsQueue(rule, estimate, lane));
}
