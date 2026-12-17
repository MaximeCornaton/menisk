import { isDirect } from "./command-line.ts";
import type { Rule } from "./rule.ts";

/**
 * Milliseconds a pass is worth. It also depends on what its key does not say: ignored files such as
 * the installed dependencies, variables, the versions of the tools.
 */
export const PASS_LIFE = 24 * 3_600_000;

/** A pass is kept when its key says what was checked: a check, run directly. */
export function keepsPass(rule: Rule, command: readonly string[]): boolean {
  return rule.cached && isDirect(command);
}
