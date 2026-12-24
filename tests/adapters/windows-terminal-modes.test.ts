import { expect, test } from "bun:test";
import { join } from "node:path";
import { bun } from "../children.ts";
import { onWindows } from "../platform.ts";
import { until } from "../until.ts";

const DOOR = join(import.meta.dir, "..", "..", "src", "adapters", "terminal-modes.ts");

/** A screen's use of the door: takes the console, says one key, gives the console back and says its modes again. */
const SCREEN = `
  const { terminalModes } = await import(${JSON.stringify(DOOR)});
  terminalModes.take();
  // One string without a space each: the pseudo console draws what a program writes, with its own codes between words.
  console.log("taken:" + process.stdin.isRaw);
  process.stdin.once("data", (key) => {
    terminalModes.giveBack();
    console.log("key:" + key + ":" + process.stdin.isRaw);
    process.exit(0);
  });`;

test.if(onWindows)(
  "a key is read as it is typed, without Enter, and the console is given back",
  async () => {
    let said = "";
    let typed = false;
    await using terminal = new Bun.Terminal({
      data(console_, bytes) {
        said += new TextDecoder().decode(bytes);
        if (!typed && said.includes("taken")) {
          typed = true;
          console_.write("x");
        }
      },
    });
    const screen = Bun.spawn(bun(SCREEN), { terminal });
    expect(await screen.exited).toBe(0);
    // The console draws what a program writes in its own time, which may be after the program has ended.
    await until(() => said.includes("key:x:false"));
    expect(said).toContain("taken:true");
  },
);
