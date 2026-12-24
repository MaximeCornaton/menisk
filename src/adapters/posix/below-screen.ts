import { BELOW_SCREEN, type BelowScreen } from "../../domain/system.ts";

/**
 * The command behind `nice`, which adds the level to the one of the caller. Without a `nice` in the path (a minimal
 * image) the command runs at its own priority: it still runs.
 */
export function niced(command: readonly string[], nice: string | null): string[] {
  return nice ? [nice, "-n", String(BELOW_SCREEN), ...command] : [...command];
}

/** macOS and Linux: `nice` in front of the command, so that only the command is lowered, never its starter. */
export const posixBelowScreen: BelowScreen = {
  start: (command, spawn) => spawn(niced(command, Bun.which("nice"))),
};
