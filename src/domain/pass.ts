import { isDirect, type NormalLine } from "./command-line.ts";
import type { Rule } from "./rule.ts";
import { DAY } from "./units.ts";
import { isComputed } from "./words.ts";

/** The main things the key of a pass does not say, as whoever gets the pass is told; `docs/architecture.md` says more. */
export const NOT_COMPARED =
  "ignored files, variables, tool versions and files outside of the repository are not compared";

/** Milliseconds a pass is worth: it also depends on what is `NOT_COMPARED`. */
export const PASS_LIFE = DAY;

/**
 * A pass is kept when its key says what was checked: a check, run directly, whose words and variables are all known. A
 * word the shell computes, or the files a wrapper reads, are not in the key, and the next run may read others.
 */
export function keepsPass(rule: Rule, line: NormalLine): boolean {
  return rule.cached && isDirect(line) && ![...line.words, ...line.assignments].some(isComputed);
}
