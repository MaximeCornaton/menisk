import { readFolder } from "../adapters/git.ts";
import { ruleFor } from "../domain/classify.ts";
import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import { keepsPass } from "../domain/pass.ts";
import { hideLine } from "../domain/redaction.ts";
import type { ChosenRule, Rule } from "../domain/rule.ts";
import { displayOf, type Location, type ShownLine, type Task, taskOf } from "../domain/task.ts";

export interface JudgedCommand extends ChosenRule {
  /** Where it runs, as a rule reads it. */
  location: Location;
  /** The top of the repository whose files a pass speaks of, undefined when no pass is kept. */
  checks: string | undefined;
}

export interface NamedCommand {
  task: Task;
  /** The line as a person reads it, its secrets hidden. */
  shown: ShownLine;
}

/** How the folder a command runs in is looked at. */
export type FolderReads = typeof readFolder;

/** What is known of a command before it is named: the rule of the line, where it runs, and its checks. */
export async function judgedCommand(
  line: NormalLine,
  path: string,
  rules: readonly Rule[],
  read: FolderReads = readFolder,
): Promise<JudgedCommand> {
  const folder = await read(path);
  const { rule, ofWrapper } = ruleFor(line, rules, folder);
  return {
    rule,
    ofWrapper,
    location: { repository: folder.repository, folder: folder.folder },
    checks: keepsPass(rule, line) ? folder.top : undefined,
  };
}

/** How the store names a command, its secrets hidden. It asks `digest`, which may need the key of the machine. */
export function namedCommand(line: NormalLine, location: Location, digest: Digest): NamedCommand {
  const hidden = hideLine(line, digest);
  return { task: taskOf(hidden, location), shown: displayOf(hidden) };
}
