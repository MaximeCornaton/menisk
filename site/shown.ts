/// <reference path="./program.d.ts" />
/**
 * What the program itself shows, made from its code by build/shown.ts, so that the page never holds a copy of what a
 * terminal prints.
 */
export interface Shown {
  /** The beginning of what the install line prints on a Mac with Claude Code, one line each. */
  install: readonly string[];
  /** The columns of the table of `menisk status`: their heads, and those a narrow window does without. */
  statusColumns: readonly { head: string; spare: boolean }[];
}
