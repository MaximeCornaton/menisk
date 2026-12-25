import { homedir } from "node:os";
import type { Doc, Report } from "../src/cli/terminal/blocks.ts";
import { type Surroundings, terminalOf } from "../src/cli/terminal/terminal.ts";

const PIPE: Surroundings = {
  tty: false,
  columns: undefined,
  plain: true,
  unicode: false,
  json: false,
  home: homedir(),
  interactive: false,
};

/** What an agent reads of a command that gave this: the pipe renderer. */
export const piped = (given: Report | Doc, { home = PIPE.home } = {}): string =>
  terminalOf({ ...PIPE, home }).render("doc" in given ? given.doc : given);

/** What a person reads at a terminal of this width. */
export const atTerminal = (
  given: Report | Doc,
  { columns = 100, plain = false, home = "/Users/ana" } = {},
): string =>
  terminalOf({ ...PIPE, tty: true, columns, plain, unicode: true, home }).render(
    "doc" in given ? given.doc : given,
  );
