/**
 * A screen whose picture breaks, for `status-live.test.ts`: `resize` draws well once and throws on the drawing a
 * resize asks for, `last` throws when it is asked what stays after `q`. Its exit code is 2 when the screen threw.
 */
import { showLive } from "../../src/cli/terminal/screen.ts";

const [breaks] = process.argv.slice(2);
const RESIZE_AFTER = 300;
const BROKEN = 2;

let drawn = 0;
const done = showLive(
  {
    look: () => {},
    lines: () => {
      if (breaks === "resize" && drawn++ > 0) throw new Error("the picture broke");
      return ["a picture"];
    },
    last: () => {
      if (breaks === "last") throw new Error("the last picture broke");
      return "a picture";
    },
  },
  { every: 60_000, suspend: () => {} },
);
if (breaks === "resize") setTimeout(() => process.stdout.emit("resize"), RESIZE_AFTER);
process.exitCode = await done.catch(() => BROKEN);
