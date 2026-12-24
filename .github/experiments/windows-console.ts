/** Temporary: whether a change of the console's modes waits on a console whose output nobody reads. Removed once read. */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "menisk-console-"));
/** How long the console is left unread. */
const UNREAD = 8_000;

const flood = (written: string) => `
  const fs = require("node:fs");
  const block = "x".repeat(65536);
  for (let n = 1; ; n++) {
    fs.writeSync(1, block);
    fs.writeFileSync(${JSON.stringify(written)}, String(n));
  }`;

const CALLS = {
  runtime: `
    const take = () => process.stdin.setRawMode(true);
    const giveBack = () => process.stdin.setRawMode(false);`,
  api: `
    const { dlopen, FFIType: t } = await import("bun:ffi");
    const { symbols } = dlopen("kernel32.dll", {
      GetStdHandle: { args: [t.i32], returns: t.i64 },
      GetConsoleMode: { args: [t.i64, t.ptr], returns: t.i32 },
      SetConsoleMode: { args: [t.i64, t.u32], returns: t.i32 },
    });
    const input = symbols.GetStdHandle(-10);
    const before = new Uint32Array(1);
    const take = () => {
      symbols.GetConsoleMode(input, before);
      symbols.SetConsoleMode(input, before[0] & ~0x7);
    };
    const giveBack = () => symbols.SetConsoleMode(input, before[0]);`,
};

const OUTPUT = {
  few: () => `process.stdout.write("x".repeat(100));`,
  full: (written: string) => `
    Bun.spawn([process.execPath, "-e", ${JSON.stringify(flood(written))}], { stdout: "inherit" });`,
};

for (const [calls, door] of Object.entries(CALLS)) {
  for (const [name, output] of Object.entries(OUTPUT)) {
    const written = join(root, `${calls}-${name}-written`);
    const outcome = join(root, `${calls}-${name}-outcome`);
    writeFileSync(written, "0");
    writeFileSync(outcome, "");
    const child = `
      const fs = require("node:fs");
      ${door}
      ${output(written)}
      await Bun.sleep(3000);
      const steps = [];
      for (const [step, act] of Object.entries({ take, giveBack })) {
        const start = Date.now();
        act();
        steps.push({ step, ms: Date.now() - start, at: Date.now() });
        fs.writeFileSync(${JSON.stringify(outcome)}, JSON.stringify(steps));
      }
      process.exit(0);`;
    let bytes = 0;
    const terminal = new Bun.Terminal({
      data(_, data) {
        bytes += data.length;
      },
    });
    const screen = Bun.spawn([process.execPath, "-e", child], { terminal });
    // Nothing reads the console while this process sleeps without giving its loop a turn.
    Bun.sleepSync(UNREAD);
    const asleep = {
      bytes,
      blocks: readFileSync(written, "utf8"),
      steps: readFileSync(outcome, "utf8"),
      woke: Date.now(),
    };
    await Promise.race([screen.exited, Bun.sleep(UNREAD)]);
    console.log(
      `EXP console-${calls}-${name} ${JSON.stringify({ asleep, code: screen.exitCode, bytes, steps: readFileSync(outcome, "utf8") })}`,
    );
    screen.kill();
    terminal.close();
  }
}
process.exit(0);
