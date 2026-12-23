import { readFolder } from "../adapters/git.ts";
import { ruleFor } from "../domain/classify.ts";
import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import { keepsPass } from "../domain/pass.ts";
import { hideLine } from "../domain/redaction.ts";
import type { Rule } from "../domain/rule.ts";
import { displayOf, type Location, type ShownLine, type Task, taskOf } from "../domain/task.ts";

export interface KnownCommand {
  rule: Rule;
  task: Task;
  /** The line as a person reads it, its secrets hidden. */
  shown: ShownLine;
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
  const hidden = hideLine(line, digest);
  return {
    rule,
    task: taskOf(hidden, folder),
    shown: displayOf(hidden),
    location: { repository: folder.repository, folder: folder.folder },
    checks: keepsPass(rule, line) ? folder.top : undefined,
  };
}
