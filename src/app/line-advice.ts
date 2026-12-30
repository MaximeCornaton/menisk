import { readFolder } from "../adapters/git.ts";
import { type Advice, adviceOf, adviceOfAround, answeredAlone } from "../domain/advice.ts";
import type { NormalLine } from "../domain/command-line.ts";
import type { Digest } from "../domain/digest.ts";
import type { Past } from "../domain/estimate.ts";
import type { Limits } from "../domain/machine.ts";
import type { Rule } from "../domain/rule.ts";
import { type FolderReads, judgedCommand } from "./known-command.ts";
import { type Around, goingAround, type Started, type Written } from "./line-of.ts";
import { type QueueView, queueView } from "./queue-view.ts";
import type { RefusalsOn } from "./refusals-on.ts";

/** Who asks about the commands of a line. */
export interface Asking {
  /** What an agent puts before a command to queue it. */
  caller: string;
  person: RefusalsOn;
  /** Whether whoever asks runs inside a job. */
  inside: () => boolean;
}

/** What the agent is told of a command of a line. */
export interface Advised {
  line: NormalLine;
  /** What was judged: the command itself, or what a queued form that goes around a rule runs. */
  judged: NormalLine;
  folder: string;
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
  { caller, person, inside }: Asking,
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
    advised.push({ line, judged: line, folder, advice });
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
    advised.push({ line, judged: runs, folder, advice: adviceOfAround(ruledBy, rule) });
  }
  return advised;
}

/** A command of a line as `explain` speaks of it: what the agent is told, and what the queue would do. */
export interface Explained extends QueueView {
  line: NormalLine;
  advice: Advice;
}

/**
 * Of the commands of a line, those the agent is told of, each with what the queue would do of it: all of them when it
 * is told of none, so that each says why. Told by the two functions above, which the hook asks too.
 */
export async function explainLine(
  commands: readonly Written[],
  rules: readonly Rule[],
  pastOf: (task: string) => Past,
  limits: Limits,
  digest: Digest,
  asking: Asking,
  read: FolderReads = readFolder,
): Promise<Explained[]> {
  const once = lookingOnce(read);
  const around = goingAround(commands, asking.person);
  const advised = answeredAlone(around)
    ? await adviceOnQueued(around, rules, once)
    : await adviceOnDirect(commands, rules, pastOf, limits, digest, asking, once);
  const told = advised.filter(({ advice }) => advice.kind !== "untold");
  const explained: Explained[] = [];
  // One command after the other, as above.
  for (const { line, judged, folder, advice } of told.length > 0 ? told : advised) {
    const view = await queueView(judged, folder, rules, pastOf, limits, digest, once);
    explained.push({ line, advice, ...view });
  }
  return explained;
}
