/**
 * What the program itself shows, put into the page by site/build.ts (build/shown.ts), so that the page never holds a
 * copy of what a terminal prints.
 */
export interface Shown {
  /** What the install line prints on a Mac with Claude Code, one line each. */
  install: readonly string[];
  /** The columns of the table of `menisk status`: their heads, and those a narrow window does without. */
  statusColumns: readonly { head: string; spare: boolean }[];
}

declare const MENISK_SHOWN: Shown;

export const shown = (): Shown => MENISK_SHOWN;
