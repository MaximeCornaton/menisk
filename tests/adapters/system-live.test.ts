import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir, uptime } from "node:os";
import { join } from "node:path";
import { memoryBelow, memoryOfThese, processes } from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import { MICROSECONDS_PER_SECOND, SECOND } from "../../src/domain/units.ts";
import { until } from "../until.ts";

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

/** A user who is root is told of every process. */
const refused = process.platform === "darwin" && process.getuid?.() !== 0;

test.skipIf(!refused)(
  "macOS keeps the footprint of a setuid program, which is not an end",
  async () => {
    const top = Bun.spawn(["/usr/bin/top", "-l", "0", "-s", "10", "-n", "0"], { stdout: "pipe" });
    try {
      await top.stdout.getReader().read();
      expect(system.memoryOf(top.pid)).toEqual({ kind: "untold" });
      const held = memoryBelow(processes(), [process.pid]);
      expect(held.complete).toBe(false);
      expect(held.gb).toBeGreaterThan(0);
    } finally {
      top.kill("SIGKILL");
      await top.exited;
    }
    expect(system.memoryOf(top.pid)).toEqual({ kind: "ended" });
  },
);

const onMac = process.platform === "darwin";

test.skipIf(!onMac)(
  "a program is of the application that answers for it, by its outermost bundle",
  async () => {
    const { appAbove } = await import("../../src/adapters/macos/responsible.ts");
    const paths: Record<number, string> = {
      1: "/Applications/Visual Studio Code.app/Contents/Frameworks/Code Helper.app/Contents/MacOS/Code Helper",
      2: "/opt/homebrew/bin/tmux",
      3: "",
    };
    const appOf = (pid: number, responsible: number | undefined) =>
      appAbove(pid, responsible, (one) => paths[one] ?? "");
    expect(appOf(9, 1)).toBe("Visual Studio Code");
    expect(appOf(9, 2)).toBeUndefined();
    expect(appOf(9, 3)).toBeUndefined();
    expect(appOf(9, undefined)).toBeUndefined();
    expect(appOf(1, 1)).toBeUndefined();
  },
);

test.skipIf(!onMac)(
  "the system names the application of a program as its adapter does",
  async () => {
    const { answersFor, appAbove } = await import("../../src/adapters/macos/responsible.ts");
    const { pid } = process;
    expect(system.appOf(pid)).toBe(appAbove(pid, answersFor(pid), system.pathOf));
  },
);

test.skipIf(!onMac)("a program answers to the one that its parent answers to", async () => {
  const { answersFor } = await import("../../src/adapters/macos/responsible.ts");
  const child = Bun.spawn(["sleep", "30"]);
  try {
    expect(answersFor(child.pid)).toBeGreaterThan(0);
    expect(answersFor(child.pid)).toBe(answersFor(process.pid));
  } finally {
    child.kill();
    await child.exited;
  }
  expect(answersFor(child.pid)).toBeUndefined();
});

test("a program that runs is not on its way out", () => {
  expect(system.leaving()).not.toContain(process.pid);
});

// A real crash leaves a report on the Mac it happens on, so only a machine of the project makes one.
test.skipIf(!(onMac && process.env.CI))(
  "a crash that no reporter answers keeps its program, with its memory, until that reporter ends",
  async () => {
    const reporter = join(import.meta.dir, "..", "cli", "crash-reporter.ts");
    const crash = "console.log(process.pid); process.abort()";
    const host = Bun.spawn([process.execPath, reporter, "under", process.execPath, "-e", crash], {
      stdout: "pipe",
      stderr: "ignore",
    });
    try {
      const { value } = await host.stdout.getReader().read();
      const pid = Number(new TextDecoder().decode(value));
      await until(() => system.leaving().includes(pid));
      process.kill(pid, "SIGKILL");
      await Bun.sleep(SECOND);
      expect(system.leaving()).toContain(pid);
      expect(memoryOfThese([pid]).gb).toBeGreaterThan(0);
      host.kill();
      await until(() => !system.leaving().includes(pid));
    } finally {
      host.kill("SIGKILL");
      await host.exited;
    }
  },
);

/** How far the figure of `top` may be from the footprint read a moment after it: a process lives between the two. */
const NEAR = 0.25;
// A macOS that changes what `top` prints is seen here, and nowhere else.
test.skipIf(process.platform !== "darwin")(
  "top tells the memory of the first process and of this one, near its footprint",
  async () => {
    const others = await system.othersMemory();
    const own = system.memoryOf(process.pid);
    if (own.kind !== "told") throw new Error("this process has no footprint");
    expect(others.get(1)).toBeGreaterThan(0);
    const told = others.get(process.pid) ?? 0;
    expect(Math.abs(told - own.bytes) / own.bytes).toBeLessThan(NEAR);
  },
);

test.skipIf(process.platform !== "darwin")(
  "a reading of top that is no longer wanted tells of nothing",
  async () => {
    expect((await system.othersMemory(AbortSignal.abort())).size).toBe(0);
  },
);
