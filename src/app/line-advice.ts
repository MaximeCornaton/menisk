import { type Advice, adviceOf, adviceOfAround, answeredAlone } from "../domain/advice.ts";
import type { NormalLine } from "../domain/command-line.ts";
import type { LineJudge, QueueJudge, Subject } from "./line-judge.ts";
import { type Around, goingAround, type Started, type Written } from "./line-of.ts";
import type { CommandForecast } from "./queue-view.ts";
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
  /** What is judged: the command itself, or what a queued form that goes around a rule runs. */
  subject: Subject;
  advice: Advice;
}

/** In place of a folder that cannot be told: no repository, no history, and no word names a folder. */
const NOWHERE = "/";

/** For commands that are about to run outside of the queue. */
export async function adviceOnDirect(
  commands: readonly Started[],
  { rules, viewed }: QueueJudge,
  { caller, person, inside }: Asking,
): Promise<Advised[]> {
  const advised: Advised[] = [];
  // One command after the other, so that no more than one git is alive, whatever the line holds.
  for (const { line, asked, folder = NOWHERE } of commands) {
    const subject = { line, folder };
    const advice = await adviceOf({
      line,
      own: rules,
      caller,
      ruledBy: () => person.speakOf(asked),
      inside,
      judged: () => viewed(subject),
    });
    advised.push({ line, subject, advice });
  }
  return advised;
}

/** For queued forms that a rule of the person may speak of: nothing is asked of the queue. */
export async function adviceOnQueued(
  queued: readonly Around[],
  { judged }: LineJudge,
): Promise<Advised[]> {
  const advised: Advised[] = [];
  // One command after the other, as above.
  for (const { line, runs, ruledBy, folder = NOWHERE } of queued) {
    const subject = { line: runs, folder };
    const { rule } = await judged(subject);
    advised.push({ line, subject, advice: adviceOfAround(ruledBy, rule) });
  }
  return advised;
}

/** A command of a line as `explain` speaks of it: what the agent is told, and what the queue would do. */
export interface Explained extends CommandForecast {
  line: NormalLine;
  advice: Advice;
}

/**
 * Of the commands of a line, those the agent is told of, each with what the queue would do of it: all of them when it
 * is told of none, so that each says why. Told by the two functions above, which the hook asks too.
 */
export async function explainLine(
  commands: readonly Written[],
  judge: QueueJudge,
  asking: Asking,
): Promise<Explained[]> {
  const around = goingAround(commands, asking.person);
  const advised = answeredAlone(around)
    ? await adviceOnQueued(around, judge)
    : await adviceOnDirect(commands, judge, asking);
  const told = advised.filter(({ advice }) => advice.kind !== "untold");
  const explained: Explained[] = [];
  // One command after the other, as above.
  for (const { line, subject, advice } of told.length > 0 ? told : advised)
    explained.push({ line, advice, ...(await judge.viewed(subject)) });
  return explained;
}
