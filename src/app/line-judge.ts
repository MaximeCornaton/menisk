import { readFolder } from "../adapters/git.ts";
import type { NormalLine } from "../domain/command-line.ts";
import type { Rule } from "../domain/rule.ts";
import { type FolderReads, type JudgedCommand, judgedCommand } from "./known-command.ts";
import { type CommandForecast, type QueueReads, queueView } from "./queue-view.ts";

/** A command of a line, and the folder it is judged in. Known by itself: another one written alike is judged apart. */
export interface Subject {
  line: NormalLine;
  folder: string;
}

/**
 * What the rules say of the commands of one line: each folder is looked at once, as a look starts a git, and each
 * subject is judged once, so that whoever asks again is given the same answer.
 */
export interface LineJudge {
  /** The rules of the person in `rules.json`. */
  rules: readonly Rule[];
  judged: (subject: Subject) => Promise<JudgedCommand>;
}

/** With what the queue would do of them, its history asked once of each. */
export interface QueueJudge extends LineJudge {
  viewed: (subject: Subject) => Promise<CommandForecast>;
}

/** Finds a thing the first time it is asked for, and keeps the promise of it. */
function once<Key, Found>(find: (key: Key) => Promise<Found>): (key: Key) => Promise<Found> {
  const kept = new Map<Key, Promise<Found>>();
  return (key) => {
    const found = kept.get(key) ?? find(key);
    kept.set(key, found);
    return found;
  };
}

/** A judge for one line, which asks nothing of the queue. */
export function lineJudge(rules: readonly Rule[], read: FolderReads = readFolder): LineJudge {
  const look = once(read);
  return { rules, judged: once(({ line, folder }) => judgedCommand(line, folder, rules, look)) };
}

/** A judge for one line, which asks the queue too. */
export function queueJudge(
  rules: readonly Rule[],
  queue: QueueReads,
  read?: FolderReads,
): QueueJudge {
  const judge = lineJudge(rules, read);
  const viewed = once(async (subject: Subject) =>
    queueView(subject.line, await judge.judged(subject), queue),
  );
  return { ...judge, viewed };
}
