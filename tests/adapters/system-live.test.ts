import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir, uptime } from "node:os";
import { join } from "node:path";
import { system } from "../../src/adapters/system.ts";
import { MICROSECONDS_PER_SECOND, SECOND } from "../../src/domain/units.ts";

// The real system, asked of processes this test owns.
/** `uptime` is told in whole seconds, and both are read a moment apart. */
const BOOT_TOLERANCE_SECONDS = 5;

test.skipIf(process.platform !== "darwin")("the boot of macOS is its uptime ago", async () => {
  const { bootTime } = await import("../../src/adapters/macos/sysctl.ts");
  const bootSeconds = Number(bootTime()) / Number(MICROSECONDS_PER_SECOND);
  expect(Math.abs(Date.now() / SECOND - uptime() - bootSeconds)).toBeLessThan(
    BOOT_TOLERANCE_SECONDS,
  );
});

test("the folder of this process is its real path", () => {
  expect(system.cwdOf(process.pid)).toBe(realpathSync(process.cwd()));
});

test("the folder of a child is the one it was started in, as the system spells it", async () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-cwd-"));
  const child = Bun.spawn(["sleep", "30"], { cwd: folder });
  try {
    expect(system.cwdOf(child.pid)).toBe(realpathSync(folder));
  } finally {
    child.kill();
    await child.exited;
    rmSync(folder, { recursive: true });
  }
});

test("a folder removed under a live process is still told", async () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-cwd-"));
  const gone = join(folder, "gone");
  mkdirSync(gone);
  const wanted = realpathSync(gone);
  const child = Bun.spawn(["sleep", "30"], { cwd: gone });
  try {
    rmSync(gone, { recursive: true });
    expect(system.cwdOf(child.pid)).toBe(wanted);
  } finally {
    child.kill();
    await child.exited;
    rmSync(folder, { recursive: true });
  }
});

// The pid of the child could be given to a new process of this user between its end and the read: a chance too small
// to matter for a test that is read in a moment.
test("the folder of a process that has ended is not told", async () => {
  const child = Bun.spawn(["true"]);
  await child.exited;
  expect(system.cwdOf(child.pid)).toBeUndefined();
});
