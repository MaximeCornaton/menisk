// Is a grace period possible on Windows? A detached process (what Bun gives a survivor) has no console, and
// CTRL_BREAK goes through a console. This starts one that listens for SIGBREAK, sends CTRL_BREAK to its group
// with GenerateConsoleCtrlEvent, and prints what happened. Evidence for the docs, not an assertion.
import { dlopen } from "bun:ffi";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const mark = join(tmpdir(), `grace-probe-${process.pid}`);
const listener = `process.on("SIGBREAK", () => { require("node:fs").writeFileSync(${JSON.stringify(mark)}, "got it"); process.exit(0); }); setTimeout(() => {}, 20000);`;
const child = Bun.spawn([process.execPath, "-e", listener], { detached: true, stdout: "ignore", stderr: "ignore" });
await Bun.sleep(1500);
const { symbols } = dlopen("kernel32.dll", {
  GenerateConsoleCtrlEvent: { args: ["u32", "u32"], returns: "i32" },
});
const CTRL_BREAK_EVENT = 1;
const sent = symbols.GenerateConsoleCtrlEvent(CTRL_BREAK_EVENT, child.pid);
await Bun.sleep(2000);
const reached = existsSync(mark);
child.kill();
rmSync(mark, { force: true });
console.log(`probe: CTRL_BREAK to a detached process, sent=${sent !== 0}, handler ran=${reached}`);
