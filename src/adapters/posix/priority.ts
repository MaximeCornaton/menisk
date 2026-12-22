import { BELOW_SCREEN, type BelowScreen } from "../../domain/system.ts";

/**
 * The `BelowScreen` strategy of macOS and Linux, from a factory over the path of `nice`. Below the screen in priority with `nice`. Without one in the path (a minimal image) the command runs at its
 * own priority: it still runs.
 */
export const belowScreenWith = (nice: string | null): BelowScreen => ({
  start: (command, spawn) =>
    spawn(nice ? [nice, "-n", String(BELOW_SCREEN), ...command] : [...command]),
});

export const posixBelowScreen = belowScreenWith(Bun.which("nice"));
