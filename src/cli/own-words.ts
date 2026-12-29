/**
 * The words of a command line that are Menisk's own: after "--" come those of another command, which may hold a
 * `--json` or a `--help` of its own.
 */
export const ownWords = (args: string[]): string[] => {
  const end = args.indexOf("--");
  return end < 0 ? args : args.slice(0, end);
};
