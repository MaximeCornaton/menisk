import { NormalLine } from "./command-line.ts";
import type { Digest } from "./digest.ts";
import { replaceSecrets } from "./secret-reader.ts";

/** The brand of a hidden line: only `hideLine` holds this key, so words of any other source are never taken for one. */
const HIDDEN: unique symbol = Symbol("hidden");

/**
 * A command line whose secrets are hidden: what a task and a shown line are made of. It names the command for the store
 * and decides nothing of it: the rule, the span and the pass are read from the line as written.
 */
export interface HiddenLine {
  readonly [HIDDEN]: true;
  readonly raw: readonly string[];
  readonly words: readonly string[];
  readonly assignments: readonly string[];
}

/** What a hidden value becomes: `#` and its digest, which tells values apart and gives none back. */
const MARK = "#";

/** Whether a word may hold a hidden value: it then says nothing of what it was. */
export const mayHoldHidden = (word: string): boolean => word.includes(MARK);

/**
 * The one entry that hides the secrets of a command line, so that no caller can hide the words and keep the line, or the
 * other way round: the reader hides the line as written, and the words and variables are read from what it gives.
 */
export function hideLine(line: NormalLine, digest: Digest): HiddenLine {
  const known = new Map<string, string>();
  const standIn = (secret: string) => {
    const stand = known.get(secret) ?? `${MARK}${digest(secret)}`;
    known.set(secret, stand);
    return stand;
  };
  const hidden = replaceSecrets(line, standIn);
  const { raw, words, assignments } = hidden ? NormalLine.of(hidden) : line;
  return { [HIDDEN]: true, raw, words, assignments };
}
