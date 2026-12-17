import type { Run } from "../domain/estimate.ts";
import type { Capacity } from "../domain/machine.ts";
import { needsQueue } from "../domain/needs-queue.ts";
import type { Rule } from "../domain/rule.ts";
import type { SimpleCommand } from "../domain/shell-line.ts";
import { type Explanation, explainCommand } from "./explain-command.ts";

export interface HeavyCommand extends Explanation {
  words: readonly string[];
}

/** In place of a folder that cannot be told: no repository, no history, and no word names a folder. */
const NOWHERE = "/";

/** In doubt a command passes: what the shell has yet to compute is taken for the cheapest, one test file. */
const cheapest = (word: string) => (/[$`]/.test(word) ? `${word}.test.ts` : word);

/** Those the queue must run, among direct commands that are about to run outside of it. */
export async function heavyCommands(
  commands: readonly SimpleCommand[],
  rules: readonly Rule[],
  runsOf: (task: string) => readonly Run[],
  capacity: Capacity,
): Promise<HeavyCommand[]> {
  const explained = await Promise.all(
    commands.map(async ({ words, folder = NOWHERE }) => ({
      ...(await explainCommand(words.map(cheapest), folder, rules, runsOf, capacity)),
      words,
    })),
  );
  return explained.filter(({ rule, estimate, lane }) => needsQueue(rule, estimate, lane));
}
