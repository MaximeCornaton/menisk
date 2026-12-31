/// <reference path="./program.d.ts" />

/**
 * What the program itself shows, so that the page never holds a copy of what a terminal prints. What is fixed is made
 * from its code by build/shown.ts, which may read its files; what moves, the page draws with the program's own pure
 * modules.
 */
export interface Shown {
  /** The beginning of what the install line prints on a Mac with Claude Code, one line each. */
  install: readonly string[];
  /** The agents Menisk serves, each by its name, by the short one of a drawing with little room, and whether Menisk
      was run inside it. */
  agents: readonly { name: string; short: string; tried: boolean }[];
}

/** What says, in a sample of the site or of the docs, that the program prints more than is shown. */
export const MORE = "…";
