import { NormalLine } from "../domain/command-line.ts";

/** Facade of the reading of a line: the hook, run and explain all read the words they are given through this one entry. */
export const lineOf = (words: readonly string[]): NormalLine => NormalLine.of(words);
