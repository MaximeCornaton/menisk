/**
 * What the program itself shows, put into the page by site/build.ts (build/shown.ts), so that the page never holds a
 * copy of what a terminal prints.
 */
export interface Shown {
  /** What the install line prints on a Mac with Claude Code, one line each. */
  install: readonly string[];
  /** The heads of the table of `menisk status`. */
  statusHeads: readonly string[];
}

declare const MENISK_SHOWN: Shown;

export const shown = (): Shown => MENISK_SHOWN;
