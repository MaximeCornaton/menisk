import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { system } from "../../src/adapters/system.ts";
import { onWindows } from "../platform.ts";

// The real system, asked of processes this test owns. Windows never tells the folder of a process.
test.skipIf(onWindows)("the folder of this process is its real path", () => {
  expect(system.look().cwdOf(process.pid)).toBe(realpathSync(process.cwd()));
});

test.skipIf(onWindows)(
  "the folder of a child is the one it was started in, as the system spells it",
  async () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-cwd-"));
    const child = Bun.spawn(["sleep", "30"], { cwd: folder });
    try {
      expect(system.look().cwdOf(child.pid)).toBe(realpathSync(folder));
    } finally {
      child.kill();
      await child.exited;
      rmSync(folder, { recursive: true });
    }
  },
);

test.skipIf(onWindows)("a folder removed under a live process is still told", async () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-cwd-"));
  const gone = join(folder, "gone");
  mkdirSync(gone);
  const wanted = realpathSync(gone);
  const child = Bun.spawn(["sleep", "30"], { cwd: gone });
  try {
    rmSync(gone, { recursive: true });
    expect(system.look().cwdOf(child.pid)).toBe(wanted);
  } finally {
    child.kill();
    await child.exited;
    rmSync(folder, { recursive: true });
  }
});

// The pid of the child could be given to a new process of this user between its end and the read: a chance too small
// to matter for a test that is read in a moment.
test.skipIf(onWindows)("the folder of a process that has ended is not told", async () => {
  const child = Bun.spawn(["true"]);
  await child.exited;
  expect(system.look().cwdOf(child.pid)).toBeUndefined();
});
