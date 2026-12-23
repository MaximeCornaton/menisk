import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { getPriority, tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Milliseconds the process that started a command may take to leave once the command has ended. The command is one
 * start of bun, the process that starts it another: far under it on any machine, so that a process that never
 * learns the end of its command (an unreferenced one on Windows, whose `exited` stayed pending) is seen.
 */
const LEAVES_WITHIN = 15_000;

test("the process that started a command leaves soon after the command has ended", async () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-launch-"));
  // Started apart, as `launch` lowers the process it runs in; the level asked is its own, so nothing is changed.
  const starter = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      join(import.meta.dir, "launch-priority.ts"),
      folder,
      String(getPriority()),
    ],
    { stdout: "ignore", stderr: "inherit" },
  );
  try {
    const left = await Promise.race([
      starter.exited,
      Bun.sleep(LEAVES_WITHIN).then(() => "stayed"),
    ]);
    expect(left).toBe(0);
  } finally {
    if (starter.exitCode === null) starter.kill();
    rmSync(folder, { recursive: true });
  }
});
