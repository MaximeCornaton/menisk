import { readFolder } from "../adapters/git.ts";
import { ruleFor } from "../domain/classify.ts";
import { keepsPass } from "../domain/pass.ts";
import type { Rule } from "../domain/rule.ts";
import { type Location, taskOf } from "../domain/task.ts";

export interface KnownCommand {
  rule: Rule;
  task: string;
  /** Where it runs, as a rule reads it. */
  location: Location;
  /** The top of the repository whose files a pass speaks of, undefined when no pass is kept. */
  checks: string | undefined;
}

/** What is known of a command before it is asked to run. */
export async function knownCommand(
  command: readonly string[],
  path: string,
  rules: readonly Rule[],
): Promise<KnownCommand> {
  const folder = await readFolder(path);
  const rule = ruleFor(command, rules, folder);
  return {
    rule,
    task: taskOf(command, folder),
    location: { repository: folder.repository, folder: folder.folder },
    checks: keepsPass(rule, command) ? folder.top : undefined,
  };
}
