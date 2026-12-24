/** Temporary: whether the runtime's raw mode call waits on a console whose output nobody reads. Removed once read. */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "menisk-console-"));
const written = join(root, "written");
const outcome = join(root, "outcome");
const flood = `
  const fs = require("node:fs");
  const block = "x".repeat(65536);
  for (let n = 1; ; n++) {
    fs.writeSync(1, block);
    fs.writeFileSync(${JSON.stringify(written)}, String(n));
  }`;
const child = `
  const fs = require("node:fs");
  const flood = Bun.spawn([process.execPath, "-e", ${JSON.stringify(flood)}], { stdout: "inherit" });
  await Bun.sleep(3000);
  const before = fs.readFileSync(${JSON.stringify(written)}, "utf8");
  const steps = [];
  const step = (name, act) => {
    const start = Date.now();
    act();
    steps.push({ name, ms: Date.now() - start, raw: process.stdin.isRaw, at: Date.now() });
    fs.writeFileSync(${JSON.stringify(outcome)}, JSON.stringify({ before, steps }));
  };
  step("take", () => process.stdin.setRawMode(true));
  step("resume", () => void process.stdin.on("data", () => {}));
  await Bun.sleep(500);
  step("giveBackWhileReading", () => process.stdin.setRawMode(false));
  step("takeWhileReadingLines", () => process.stdin.setRawMode(true));
  step("again", () => process.stdin.setRawMode(false));
  const after = fs.readFileSync(${JSON.stringify(written)}, "utf8");
  fs.writeFileSync(${JSON.stringify(outcome)}, JSON.stringify({ before, after, steps }));
  flood.kill();
  process.exit(0);`;

const say = (name: string, value: unknown) => console.log(`EXP ${name} ${JSON.stringify(value)}`);
writeFileSync(written, "0");
let bytes = 0;
const terminal = new Bun.Terminal({
  data(_, data) {
    bytes += data.length;
  },
});
const screen = Bun.spawn([process.execPath, "-e", child], { terminal });
// Nothing reads the console while this process sleeps without giving its loop a turn.
Bun.sleepSync(10_000);
const woke = Date.now();
say("console-while-asleep", {
  bytes,
  written: readFileSync(written, "utf8"),
  outcome: attempt(),
  woke,
});
await Promise.race([screen.exited, Bun.sleep(10_000)]);
say("console-after", { code: screen.exitCode, bytes, outcome: attempt() });
screen.kill();
terminal.close();
process.exit(0);

function attempt(): string {
  try {
    return readFileSync(outcome, "utf8");
  } catch {
    return "none";
  }
}
