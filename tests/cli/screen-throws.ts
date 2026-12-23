/**
 * A screen that breaks, for `status-live.test.ts`: `resize` draws well once and throws on the drawing a resize asks
 * for, `last` throws when it is asked what stays after `q`, `take` cannot take the terminal again once Ctrl-Z gave it
 * back (its stop is its own continue), `look` has its readings, every 100 ms, throw once the file named after it exists.
 * Its exit code is 2 when the picture threw, what the screen gives otherwise.
 */
import { existsSync } from "node:fs";
import { suspendThisProcess } from "../../src/adapters/suspend.ts";
import { setExitStatus } from "../../src/cli/end-with.ts";
import { showLive } from "../../src/cli/terminal/screen.ts";
import { Exit, type RunEnding } from "../../src/domain/exits.ts";

const [breaks, marker] = process.argv.slice(2);
const RESIZE_AFTER = 300;
const READING_EVERY = 100;
/** No reading in the time of a test. */
const QUIET = 60_000;
const BROKEN: RunEnding = "forThePerson";

if (breaks === "take") {
  const setRawMode = process.stdin.setRawMode.bind(process.stdin);
  let taken = 0;
  process.stdin.setRawMode = (mode) => {
    if (mode && ++taken > 1) throw new Error("the terminal cannot be taken again");
    return setRawMode(mode);
  };
}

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
      return "a picture";
    },
  },
  {
    every: breaks === "look" ? READING_EVERY : QUIET,
    suspend:
      breaks === "take" ? () => void process.kill(process.pid, "SIGCONT") : suspendThisProcess,
  },
);
if (breaks === "resize") setTimeout(() => process.stdout.emit("resize"), RESIZE_AFTER);
setExitStatus(Exit.run.exit(await done.catch(() => BROKEN)));
