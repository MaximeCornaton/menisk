import { MODES_REFUSED, type TerminalModes } from "../../domain/terminal-modes.ts";

/**
 * The modes of the console, through the raw mode of the runtime: it alone then reads the keys one at a time, since it
 * reads a console by lines until it is told, whatever the console's own modes say. On a console that takes no output
 * the call does not wait (unlike on macOS and Linux). Covered by `tests/adapters/windows-terminal-modes.test.ts`, on a
 * pseudo console: the screen tests need the pty of python, which Windows has not.
 */
export const terminalModes: TerminalModes = {
  take: () => {
    process.stdin.setRawMode(true);
    if (!process.stdin.isRaw) throw new Error(MODES_REFUSED);
  },
  giveBack: () => {
    if (process.stdin.isRaw) process.stdin.setRawMode(false);
  },
};
