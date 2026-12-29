import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import type { Past } from "../domain/estimate.ts";
import type { Limits } from "../domain/machine.ts";
import { isRefused, type Rule } from "../domain/rule.ts";
import type { SimpleCommand } from "../domain/shell-line.ts";
import { type Explanation, explainCommand } from "./explain-command.ts";
import { judgedCommand } from "./known-command.ts";
import type { RefusalsOn } from "./refusals-on.ts";

/** A line that the hook read, and the folder it starts in: undefined when a `cd` to a word the shell computes hides it. */
export interface Started {
  line: NormalLine;
  folder: string | undefined;
  /** As it was typed, for the rules of the person. */
  typed: Pick<SimpleCommand, "stage" | "pipeline">;
}

export interface HeavyCommand extends Explanation {
  line: NormalLine;
}

/** In place of a folder that cannot be told: no repository, no history, and no word names a folder. */
const NOWHERE = "/";

/** Those the agent is told of, among commands that are about to run outside of the queue. */
export async function heavyCommands(
  commands: readonly Started[],
  rules: readonly Rule[],
  pastOf: (task: string) => Past,
  limits: Limits,
  digest: Digest,
  person: RefusalsOn,
): Promise<HeavyCommand[]> {
  const explained = await Promise.all(
    commands.map(async ({ line, typed, folder = NOWHERE }) => {
      const ruled = () => person.speakOf(typed).length > 0;
      const explanation = await explainCommand(line, folder, rules, pastOf, limits, digest, ruled);
      return { ...explanation, line };
    }),
  );
  return explained.filter(({ silence }) => silence === undefined);
}

/** A queued form that a rule of the person may speak of, and the rule of Menisk that refuses what it runs, if one does. */
export interface Around {
  line: NormalLine;
  refusal: Rule | undefined;
}

/** A rule of Menisk is answered first: writing the command plain would only be met by it. */
export function aroundRules(
  queued: readonly (Started & { runs: NormalLine })[],
  rules: readonly Rule[],
): Promise<Around[]> {
  return Promise.all(
    queued.map(async ({ line, runs, folder = NOWHERE }) => {
      const { rule } = await judgedCommand(runs, folder, rules);
      return { line, refusal: isRefused(rule, false) ? rule : undefined };
    }),
  );
}
