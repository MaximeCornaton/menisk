import { BELOW_SCREEN, type BelowScreen } from "../../domain/system.ts";

/**
 * Below the screen in priority with `nice`. Without one in the path (a minimal image) the command runs at its
 * own priority: it still runs.
 */
export const belowScreenWith = (nice: string | null): BelowScreen => ({
  command: (command) => (nice ? [nice, "-n", String(BELOW_SCREEN), ...command] : [...command]),
  started() {},
});

export const posixBelowScreen = belowScreenWith(Bun.which("nice"));
