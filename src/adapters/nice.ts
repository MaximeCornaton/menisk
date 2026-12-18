/** Without a `nice` in the path (a minimal image) the command runs at its own priority: it still runs. */
export function niced(command: readonly string[], nice: string | null): string[] {
  return nice ? [nice, "-n", "10", ...command] : [...command];
}

/** How macOS and Linux lower a priority: `nice` before the command. */
export function lowerWithNice<T>(
  command: readonly string[],
  start: (words: readonly string[]) => T,
): T {
  return start(niced(command, Bun.which("nice")));
}
