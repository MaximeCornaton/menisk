import { readFolder } from "../adapters/git.ts";
import { type Advice, adviceOf, adviceOfAround, answeredAlone } from "../domain/advice.ts";
import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import type { Past } from "../domain/estimate.ts";
import type { Limits } from "../domain/machine.ts";
import type { Refusal } from "../domain/person-rules.ts";
import type { Rule } from "../domain/rule.ts";
import { type Asking, type Explanation, explainCommand, queueView } from "./explain-command.ts";
import { type FolderReads, judgedCommand } from "./known-command.ts";
import type { Started, Written } from "./line-of.ts";
import type { RefusalsOn } from "./refusals-on.ts";

/** A queued form that a rule of the person may speak of: what it runs, and that rule. */
export interface Around extends Started {
  runs: NormalLine;
  ruledBy: Refusal;
}

/** What the agent is told of a command of a line. */
export interface Advised {
  line: NormalLine;
  advice: Advice;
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

/** For commands that are about to run outside of the queue. */
export async function adviceOnDirect(
  commands: readonly Started[],
  rules: readonly Rule[],
  pastOf: (task: string) => Past,
  limits: Limits,
  digest: Digest,
  { caller, person, inside }: Pick<Asking, "caller" | "inside"> & { person: RefusalsOn },
  read: FolderReads = readFolder,
): Promise<Advised[]> {
  const once = lookingOnce(read);
  const advised: Advised[] = [];
  // One command after the other, so that no more than one git is alive, whatever the line holds.
  for (const { line, asked, folder = NOWHERE } of commands) {
    const advice = await adviceOf({
      line,
      own: rules,
      caller,
      ruledBy: () => person.speakOf(asked),
      inside,
      judged: () => queueView(line, folder, rules, pastOf, limits, digest, once),
    });
    advised.push({ line, advice });
  }
  return advised;
}

/** For queued forms that a rule of the person may speak of: nothing is asked of the queue. */
export async function adviceOnQueued(
  queued: readonly Around[],
  rules: readonly Rule[],
  read: FolderReads = readFolder,
): Promise<Advised[]> {
  const once = lookingOnce(read);
  const advised: Advised[] = [];
  // One command after the other, as above.
  for (const { line, runs, ruledBy, folder = NOWHERE } of queued) {
    const { rule } = await judgedCommand(runs, folder, rules, once);
    advised.push({ line, advice: adviceOfAround(ruledBy, rule) });
  }
  return advised;
}

/** A command of a line as `explain` speaks of it. */
export interface Explained {
  line: NormalLine;
  explanation: Explanation;
}

/**
 * Of the commands of a line, those the agent is told of, each with what the queue knows of it: all of them when it is
 * told of none, so that each says why.
 */
export async function explainLine(
  commands: readonly Written[],
  rules: readonly Rule[],
  pastOf: (task: string) => Past,
  limits: Limits,
  digest: Digest,
  { caller, person, inside }: Pick<Asking, "caller" | "inside"> & { person: RefusalsOn },
  read: FolderReads = readFolder,
): Promise<Explained[]> {
  const once = lookingOnce(read);
  const all: Explained[] = [];
  const around: Explained[] = [];
  // One command after the other, as above.
  for (const { line, asked, queued, folder = NOWHERE } of commands) {
    const ruledBy = queued && person.speakOf(queued.asked);
    const explanation = await explainCommand(
      // A queued form that goes around a rule is judged by what it queues.
      queued && ruledBy ? queued.runs : line,
      folder,
      rules,
      pastOf,
      limits,
      digest,
      { caller, around: ruledBy, ruledBy: () => person.speakOf(asked), inside },
      once,
    );
    all.push({ line, explanation });
    if (ruledBy) around.push({ line, explanation });
  }
  if (answeredAlone(around)) return around;
  const told = all.filter(({ explanation }) => explanation.advice.kind !== "untold");
  return told.length > 0 ? told : all;
}
