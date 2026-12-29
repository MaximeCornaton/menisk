/// <reference path="./program.d.ts" />
import { terminalOf } from "../src/cli/terminal/terminal.ts";

/**
 * What the program itself shows, so that the page never holds a copy of what a terminal prints. What is fixed is made
 * from its code by build/shown.ts, which may read its files; what moves, the page draws with the program's own pure
 * modules.
 */
export interface Shown {
  /** The beginning of what the install line prints on a Mac with Claude Code, one line each. */
  install: readonly string[];
  /** The agents Menisk serves, each by its name and by the short one of a drawing with little room. */
  agents: readonly { name: string; short: string }[];
}

/** What says, in a sample of the site or of the docs, that the program prints more than is shown. */
export const MORE = "…";

/** The terminal the page writes what the program prints for: a person's, without colours, as wide as one may be. */
export const PAGE_TERMINAL = terminalOf({
  tty: true,
  columns: Number.MAX_SAFE_INTEGER,
  plain: true,
  unicode: true,
  json: false,
  home: "",
  interactive: false,
});
