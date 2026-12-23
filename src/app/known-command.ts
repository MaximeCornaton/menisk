import { readFolder } from "../adapters/git.ts";
import { ruleFor } from "../domain/classify.ts";
import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import { keepsPass } from "../domain/pass.ts";
import type { Rule } from "../domain/rule.ts";
import { type Location, type Task, taskOf } from "../domain/task.ts";

export interface KnownCommand {
  rule: Rule;
  task: Task;
  /** Where it runs, as a rule reads it. */
  location: Location;
  /** The top of the repository whose files a pass speaks of, undefined when no pass is kept. */
  checks: string | undefined;
}

/** What is known of a command before it is asked to run. */
export async function knownCommand(
  line: NormalLine,
  path: string,
  rules: readonly Rule[],
  digest: Digest,
): Promise<KnownCommand> {
  const folder = await readFolder(path);
  const rule = ruleFor(line.words, rules, folder);
  return {
    rule,
    task: taskOf(line, folder, digest),
    location: { repository: folder.repository, folder: folder.folder },
    checks: keepsPass(rule, line) ? folder.top : undefined,
  };
}
