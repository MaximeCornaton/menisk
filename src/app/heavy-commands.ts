import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import type { Past } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { needsQueue } from "../domain/needs-queue.ts";
import type { Rule } from "../domain/rule.ts";
import { type Explanation, explainCommand } from "./explain-command.ts";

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

/** Those the queue must run, among direct commands that are about to run outside of it. */
export async function heavyCommands(
  commands: readonly Started[],
  rules: readonly Rule[],
  pastOf: (task: string) => Past,
  capacity: Capacity,
  digest: Digest,
): Promise<HeavyCommand[]> {
  const explained = await Promise.all(
    commands.map(async ({ line, folder = NOWHERE }) => ({
      ...(await explainCommand(line, folder, rules, pastOf, capacity, digest)),
      line,
    })),
  );
  return explained.filter(({ rule, estimate, lane }) => needsQueue(rule, estimate, lane));
}
