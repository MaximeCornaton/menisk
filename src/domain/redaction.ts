import { NormalLine } from "./command-line.ts";
import { DIGEST_DIGITS, type Digest, NO_KEY, unkeyed } from "./digest.ts";
import { replaceSecrets } from "./secret-reader.ts";

/** The brand of a hidden line: only `hideLine` holds this key, so words of any other source are never taken for one. */
const HIDDEN: unique symbol = Symbol("hidden");

/**
 * A command line as written, its secrets hidden: what a task and a shown line are made of. It names the command for the
 * store and decides nothing of it: the rule, the span and the pass are read from the line that runs.
 */
export interface HiddenLine {
  readonly [HIDDEN]: true;
  readonly raw: readonly string[];
}

/** What a hidden value becomes: `#` and its digest, which tells values apart and gives none back. */
const MARK = "#";

/** A whole mark: any other `#`, as in the name of a file, is a character like any other. */
const HIDDEN_VALUE = new RegExp(`${MARK}(?:[0-9a-f]{${DIGEST_DIGITS}}|${NO_KEY})`);

/** Whether a word holds a hidden value: it then says nothing of what it was. */
export const holdsHidden = (word: string): boolean => HIDDEN_VALUE.test(word);

/**
 * The one entry that hides the secrets of a command line: the line as written is all that leaves it, so no caller can
 * hide a part and keep another.
 */
export function hideLine(line: NormalLine, digest: Digest): HiddenLine {
  const known = new Map<string, string>();
  const standIn = (secret: string) => {
    const stand = known.get(secret) ?? `${MARK}${digest(secret)}`;
    known.set(secret, stand);
    return stand;
  };
  return { [HIDDEN]: true, raw: replaceSecrets(line, standIn) ?? line.raw };
}

/** The program of a command as it is said where no store is: its first word, which may be a variable by mistake. */
export const shownProgram = (command: readonly string[]): string =>
  hideLine(NormalLine.of(command), unkeyed).raw[0] ?? "";
