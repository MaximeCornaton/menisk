/**
 * A screen that breaks or tells, for `status-live.test.ts`: `resize` draws well once and throws on the drawing a
 * resize asks for, `last` throws when it is asked what stays after `q`, `take` cannot take the terminal again once
 * Ctrl-Z gave it back (its stop is its own continue), `look` has its readings, every 100 ms, throw once the file named
 * after it exists. `leaving` breaks nothing: it makes the file named after it when it is asked what stays after `q`,
 * the moment it begins to give the terminal back.
 * Its exit code is 2 when the picture threw, what the screen gives otherwise.
 */
import { existsSync, writeFileSync } from "node:fs";
import { suspendThisProcess } from "../../src/adapters/suspend.ts";
import { terminalModes } from "../../src/adapters/terminal-modes.ts";
import { setExitStatus } from "../../src/cli/end-with.ts";
import { showLive } from "../../src/cli/terminal/screen.ts";
import { Exit, type RunEnding } from "../../src/domain/exits.ts";
import type { TerminalModes } from "../../src/domain/terminal-modes.ts";

const [breaks, marker] = process.argv.slice(2);
const RESIZE_AFTER = 300;
const READING_EVERY = 100;
/** No reading in the time of a test. */
const QUIET = 60_000;
const BROKEN: RunEnding = "forThePerson";

let taken = 0;
/** The real modes, but for `take`: they are taken once. */
const modes: TerminalModes = {
  take: () => {
    if (breaks === "take" && ++taken > 1) throw new Error("the terminal cannot be taken again");
    terminalModes.take();
  },
  giveBack: terminalModes.giveBack,
};

let drawn = 0;
const done = showLive(
  {
    look: () => {
      if (breaks === "look" && marker && existsSync(marker)) throw new Error("the reading broke");
    },
    lines: () => {
      if (breaks === "resize" && drawn++ > 0) throw new Error("the picture broke");
      return ["a picture"];
    },
    last: () => {
      if (breaks === "last") throw new Error("the last picture broke");
      if (breaks === "leaving" && marker) writeFileSync(marker, "");
      return "a picture";
    },
  },
  {
    every: breaks === "look" ? READING_EVERY : QUIET,
    modes,
    suspend:
      breaks === "take" ? () => void process.kill(process.pid, "SIGCONT") : suspendThisProcess,
  },
);
if (breaks === "resize") setTimeout(() => process.stdout.emit("resize"), RESIZE_AFTER);
setExitStatus(Exit.run.exit(await done.catch(() => BROKEN)));
