import { isDirect, type NormalLine } from "./command-line.ts";
import { DAY } from "./day.ts";
import type { Rule } from "./rule.ts";
import { isComputed } from "./words.ts";

/**
 * Milliseconds a pass is worth. It also depends on what its key does not say: ignored files such as
 * the installed dependencies, variables, the versions of the tools.
 */
export const PASS_LIFE = DAY;

/**
 * A pass is kept when its key says what was checked: a check, run directly, whose words and variables are all known. A
 * word the shell computes, or the files a wrapper reads, are not in the key, and the next run may read others.
 */
export function keepsPass(rule: Rule, line: NormalLine): boolean {
  return rule.cached && isDirect(line) && ![...line.words, ...line.assignments].some(isComputed);
}
