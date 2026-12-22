import { BELOW_SCREEN, type BelowScreen } from "../../domain/system.ts";

/**
 * The `BelowScreen` strategy of macOS and Linux, from a factory over the level and the path of `nice`: the command
 * is started with `nice -n <level>`. Without one in the path (a minimal image) the command runs at its own
 * priority: it still runs.
 */
export const belowScreenWith = (level: number, nice: string | null): BelowScreen => ({
  start: (command, spawn) => spawn(nice ? [nice, "-n", String(level), ...command] : [...command]),
});

export const posixBelowScreen = belowScreenWith(BELOW_SCREEN, Bun.which("nice"));
