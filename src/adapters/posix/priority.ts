/** Without a `nice` in the path (a minimal image) the command runs at its own priority: it still runs. */
export function niced(command: readonly string[], nice: string | null): string[] {
  return nice ? [nice, "-n", "10", ...command] : [...command];
}

/** Below the screen in priority: with `nice` where there is one. */
export const lowered = (command: readonly string[]): string[] => niced(command, Bun.which("nice"));
