import { NormalLine } from "../domain/command-line.ts";
import type { Asked, Refusal } from "../domain/person-rules.ts";
import { askedOf } from "../domain/queued-form.ts";
import { simpleCommands } from "../domain/shell-line.ts";
import type { RefusalsOn } from "./refusals-on.ts";

/** Facade of the reading of a line: the hook, run and explain all read the words they are given through this one entry. */
export const lineOf = (words: readonly string[]): NormalLine => NormalLine.of(words);

/** A command of a shell line, and the folder it starts in: undefined when a `cd` to a word the shell computes hides it. */
export interface Started {
  line: NormalLine;
  folder: string | undefined;
  /** What the rules of the person are asked about. */
  asked: Asked;
}

/** A command as the line holds it. */
export interface Written extends Started {
  /** When it is written behind `menisk run`: what it runs, and what the rules are asked about it. */
  queued: { runs: NormalLine; asked: Asked } | undefined;
}

/** A queued form that a rule of the person may speak of: what it runs, and that rule. */
export interface Around extends Omit<Started, "asked"> {
  runs: NormalLine;
  ruledBy: Refusal;
}

/** The commands of a shell line started in a folder, for the hook and `explain`. None when no command can be read. */
export const commandsOf = (line: string, folder: string): Written[] =>
  askedOf(line, simpleCommands(line, folder)).map(
    ({ command: { words, folder }, asked, queued }) => ({
      line: lineOf(words),
      folder,
      asked,
      queued: queued && { runs: lineOf(queued.runs), asked: queued.asked },
    }),
  );

/** Those of the commands that are queued forms going around a rule of the person. */
export const goingAround = (commands: readonly Written[], person: RefusalsOn): Around[] =>
  commands.flatMap(({ line, folder, queued }) => {
    const ruledBy = queued && person.speakOf(queued.asked);
    return ruledBy ? [{ line, folder, runs: queued.runs, ruledBy }] : [];
  });
