import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { linuxAt } from "../../src/adapters/linux/system.ts";
import { NoAnswer, RefusedFact, Unsupported } from "../../src/adapters/no-answer.ts";
import type { Pressure } from "../../src/domain/queue.ts";
import { BYTES_PER_GB, BYTES_PER_KB } from "../../src/domain/units.ts";

// A Linux that is a folder: what the system reads, and what it decides of it.
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "menisk-linux-"));
});
afterEach(() => rmSync(root, { recursive: true }));

const psi = (some: number, full: number) =>
  `some avg10=${some.toFixed(2)} avg60=0.00 avg300=0.00 total=1\nfull avg10=${full.toFixed(2)} avg60=0.00 avg300=0.00 total=1\n`;
const meminfo = (total: number, available: number) =>
  `MemTotal: ${Math.round((total * BYTES_PER_GB) / BYTES_PER_KB)} kB\nMemFree: 1 kB\nMemAvailable: ${Math.round((available * BYTES_PER_GB) / BYTES_PER_KB)} kB\n`;

function machine(files: Record<string, string>) {
  const all = {
    "/proc/self/status": "Cpus_allowed_list:\t0-7\n",
    "/proc/self/cgroup": "0::/\n",
    "/sys/fs/cgroup/cgroup.controllers": "memory cpu\n",
    ...files,
  };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(join(root, dirname(name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return linuxAt(root);
}

const CASES: [string, Record<string, string>, Pressure][] = [
  [
    "16 GB with 2% available and a quiet PSI",
    { "/proc/meminfo": meminfo(16, 0.3), "/proc/pressure/memory": psi(0, 0) },
    "critical",
  ],
  ["16 GB with 2% available and no PSI", { "/proc/meminfo": meminfo(16, 0.3) }, "critical"],
  ["8 GB of 16 GB available and no PSI", { "/proc/meminfo": meminfo(16, 8) }, "normal"],
  [
    "a container at 15.9 of 16 GB, its machine at ease",
    {
      "/proc/meminfo": meminfo(64, 40),
      "/proc/pressure/memory": psi(0, 0),
      "/sys/fs/cgroup/memory.max": `${16 * BYTES_PER_GB}\n`,
      "/sys/fs/cgroup/memory.current": `${Math.round(15.9 * BYTES_PER_GB)}\n`,
      "/sys/fs/cgroup/memory.pressure": psi(0, 0),
    },
    "critical",
  ],
  [
    "a container at 15.9 of 16 GB that can drop 4 GB of files",
    {
      "/proc/meminfo": meminfo(64, 40),
      "/sys/fs/cgroup/memory.max": `${16 * BYTES_PER_GB}\n`,
      "/sys/fs/cgroup/memory.current": `${Math.round(15.9 * BYTES_PER_GB)}\n`,
      "/sys/fs/cgroup/memory.stat": `inactive_file ${4 * BYTES_PER_GB}\n`,
    },
    "normal",
  ],
  [
    "memory.high of 8 GB below a machine of 64, its own cgroup stalling",
    {
      "/proc/self/cgroup": "0::/user.slice/run.scope\n",
      "/proc/meminfo": meminfo(64, 40),
      "/proc/pressure/memory": psi(0, 0),
      "/sys/fs/cgroup/user.slice/run.scope/memory.max": "max\n",
      "/sys/fs/cgroup/user.slice/run.scope/memory.high": `${8 * BYTES_PER_GB}\n`,
      "/sys/fs/cgroup/user.slice/run.scope/memory.pressure": psi(80, 60),
    },
    "critical",
  ],
  [
    "a container without a limit whose own cgroup stalls, its machine quiet",
    {
      "/proc/meminfo": meminfo(64, 40),
      "/proc/pressure/memory": psi(0, 0),
      "/sys/fs/cgroup/memory.max": "max\n",
      "/sys/fs/cgroup/memory.pressure": psi(80, 60),
    },
    "critical",
  ],
];

test.each(CASES)("pressure of %s", (_, files, pressure) => {
  expect(machine(files).pressure()).toBe(pressure);
});

test("the machine's PSI counts when the own cgroup has none", () => {
  const files = { "/proc/meminfo": meminfo(16, 8), "/proc/pressure/memory": psi(30, 0) };
  expect(machine(files).pressure()).toBe("warning");
});

test("an unreadable PSI is no stall, an unreadable MemAvailable is no answer", () => {
  expect(machine({ "/proc/meminfo": meminfo(16, 8), "/proc/pressure/memory": "" }).pressure()).toBe(
    "normal",
  );
  expect(() => machine({ "/proc/meminfo": "MemTotal: 1 kB\n" }).pressure()).toThrow(NoAnswer);
});

const ROLLUP = "Pss: 100 kB\nSwapPss: 0 kB\n";
const STATUS = "VmRSS: 200 kB\nVmSwap: 0 kB\n";
/** A file that is there and cannot be read, whoever reads: a folder stands in its place. */
const unreadable = (name: string) => mkdirSync(join(root, name), { recursive: true });

test("the memory of a process is its rollup, else its status, and it says when it has ended", () => {
  const linux = machine({ "/proc/7/status": STATUS, "/proc/8/smaps_rollup": ROLLUP });
  expect(linux.memoryOf(8)).toEqual({ kind: "told", bytes: 100 * BYTES_PER_KB });
  expect(linux.memoryOf(7)).toEqual({ kind: "told", bytes: 200 * BYTES_PER_KB });
  unreadable("/proc/7/smaps_rollup");
  expect(linux.memoryOf(7)).toEqual({ kind: "told", bytes: 200 * BYTES_PER_KB });
  expect(linux.memoryOf(9)).toEqual({ kind: "ended" });
});

test("a process whose status is there and cannot be read is untold, never ended", () => {
  const linux = machine({});
  unreadable("/proc/7/status");
  expect(linux.memoryOf(7)).toEqual({ kind: "untold" });
});

test("the memory a process has of its own is read in its status alone, never in its rollup", () => {
  const linux = machine({
    "/proc/7/status": "RssAnon:\t150 kB\nRssFile:\t40 kB\nVmSwap:\t10 kB\n",
    "/proc/7/smaps_rollup": ROLLUP,
    "/proc/8/status": "Name:\tkworker\n",
  });
  expect(linux.ownMemoryOf(7)).toEqual({ kind: "told", bytes: 160 * BYTES_PER_KB });
  expect(linux.ownMemoryOf(8)).toEqual({ kind: "untold" });
  expect(linux.ownMemoryOf(9)).toEqual({ kind: "ended" });
  unreadable("/proc/6/status");
  expect(linux.ownMemoryOf(6)).toEqual({ kind: "untold" });
});

test("the memory is the smallest limit of the cgroup and of every one above it, memory.high included", () => {
  const system = machine({
    "/proc/self/cgroup": "0::/a/b\n",
    "/proc/meminfo": meminfo(64, 40),
    "/sys/fs/cgroup/a/memory.max": `${12 * BYTES_PER_GB}\n`,
    "/sys/fs/cgroup/a/b/memory.max": "max\n",
    "/sys/fs/cgroup/a/b/memory.high": `${10 * BYTES_PER_GB}\n`,
  });
  expect(system.hardware().memory).toBe(10);
});

test("the ceiling is what kills, the RAM and memory.max, and never memory.high, which only throttles", () => {
  const nested = {
    "/proc/self/cgroup": "0::/a/b\n",
    "/proc/meminfo": meminfo(64, 40),
    "/sys/fs/cgroup/a/memory.max": `${12 * BYTES_PER_GB}\n`,
    "/sys/fs/cgroup/a/b/memory.max": "max\n",
    "/sys/fs/cgroup/a/b/memory.high": `${10 * BYTES_PER_GB}\n`,
  };
  expect(machine(nested).ceiling()).toBe(12);
  expect(
    machine({ ...nested, "/sys/fs/cgroup/a/b/memory.max": `${20 * BYTES_PER_GB}\n` }).ceiling(),
  ).toBe(12);
  expect(machine({ ...nested, "/sys/fs/cgroup/a/memory.max": "max\n" }).ceiling()).toBe(64);
});

test("the cores are physical and a quota takes from them, at least one", () => {
  const siblings = Object.fromEntries(
    [0, 1, 2, 3].map((cpu) => [
      `/sys/devices/system/cpu/cpu${cpu}/topology/thread_siblings_list`,
      `${cpu % 2 ? cpu - 1 : cpu},${cpu % 2 ? cpu : cpu + 1}\n`,
    ]),
  );
  const files = {
    ...siblings,
    "/proc/self/status": "Cpus_allowed_list:\t0-3\n",
    "/proc/meminfo": meminfo(16, 8),
  };
  expect(machine(files).hardware().cores).toBe(2);
  expect(machine({ ...files, "/sys/fs/cgroup/cpu.max": "50000 100000\n" }).hardware().cores).toBe(
    1,
  );
  expect(machine({ ...files, "/sys/fs/cgroup/cpu.max": "max 100000\n" }).hardware().cores).toBe(2);
});

test("without cgroup v2 the limits are unknown: neither memory nor pressure is guessed", () => {
  const system = machine({ "/proc/meminfo": meminfo(16, 8) });
  rmSync(join(root, "sys"), { recursive: true });
  expect(() => system.hardware()).toThrow(Unsupported);
  expect(() => system.ceiling()).toThrow(Unsupported);
  expect(() => system.pressure()).toThrow(Unsupported);
});

// /proc/<pid>/exe and /proc/<pid>/cwd are links: the kernel adds " (deleted)" to the target of one that was removed.
const PID = 4242;
const linkAt = (name: string, target: string) => {
  mkdirSync(join(root, "proc", String(PID)), { recursive: true });
  symlinkSync(target, join(root, "proc", String(PID), name));
};

// The view is the pid namespace, told only where /proc is the one of this process.
const viewWith = (self: string | undefined, namespace: string | undefined) => {
  mkdirSync(join(root, "proc", "self", "ns"), { recursive: true });
  rmSync(join(root, "proc", "self"), { recursive: true });
  if (self === undefined) return linuxAt(root);
  mkdirSync(join(root, "proc", self, "ns"), { recursive: true });
  symlinkSync(self, join(root, "proc", "self"));
  if (namespace !== undefined) symlinkSync(namespace, join(root, "proc", self, "ns", "pid"));
  return linuxAt(root);
};

test("the view of a process is its pid namespace", () => {
  expect(viewWith(String(process.pid), "pid:[4026531836]").view()).toBe("pid:[4026531836]");
});

test.each([
  ["a /proc of another namespace", String(process.pid + 1), "pid:[4026532000]"],
  ["a /proc that does not know this process", undefined, undefined],
  ["no namespace told", String(process.pid), undefined],
])("there is no view with %s", (_, self, namespace) => {
  expect(viewWith(self, namespace).view()).toBeUndefined();
});

test("a namespace that cannot be read this time is no answer, never no view", () => {
  const system = viewWith(String(process.pid), undefined);
  // Not a link: the reading fails with a code that says neither gone nor forbidden.
  writeFileSync(join(root, "proc", String(process.pid), "ns", "pid"), "");
  expect(() => system.view()).toThrow(NoAnswer);
});

test("the folder of a process is its link, with the same rule for a removed one as its program", () => {
  linkAt("cwd", "/work/here (deleted)");
  linkAt("exe", "/bin/tool (deleted)");
  const system = linuxAt(root);
  expect(system.cwdOf(PID)).toBe("/work/here");
  expect(system.pathOf(PID)).toBe("/bin/tool");
});

test("the folder of a process that is gone, or that is not readable, is not told", () => {
  expect(linuxAt(root).cwdOf(PID)).toBeUndefined();
});

/** Root reads a file whatever its mode says: there nothing can be refused. */
const ROOT_USER = process.getuid?.() === 0;
const HARDWARE = { "/proc/meminfo": meminfo(16, 8) };

test.skipIf(ROOT_USER)("there is no view where the namespace may not be read", () => {
  const system = viewWith(String(process.pid), "pid:[4026531836]");
  const folder = join(root, "proc", String(process.pid), "ns");
  chmodSync(folder, 0);
  try {
    expect(system.view()).toBeUndefined();
  } finally {
    chmodSync(folder, 0o700);
  }
});

test.each(["/proc/meminfo", "/proc/self/status"])("a machine without %s is refused", (name) => {
  const linux = machine(HARDWARE);
  rmSync(join(root, name));
  expect(() => linux.hardware()).toThrow(RefusedFact);
});

test("a process is named with the boot: without its id, none can be, for good", () => {
  const boot = "/proc/sys/kernel/random/boot_id";
  const stat = `${PID} (node) S ${Array(18).fill("1").join(" ")} 500 0`;
  const files = { [`/proc/${PID}/stat`]: stat };
  expect(machine({ ...files, [boot]: "one-boot\n" }).startOf(PID)).toBe("one-boot:500");
  rmSync(join(root, boot));
  expect(() => machine(files).startOf(PID)).toThrow(RefusedFact);
  // A sandbox may mask the file rather than remove it.
  expect(() => machine({ ...files, [boot]: "" }).startOf(PID)).toThrow(RefusedFact);
});

const OWN_STAT = `/proc/${process.pid}/stat`;

test("a run whose own stat is not there is never named, a process that is gone has only ended", () => {
  const linux = machine({});
  expect(() => linux.startOf(process.pid)).toThrow(RefusedFact);
  expect(linux.startOf(PID)).toBeUndefined();
});

test.skipIf(ROOT_USER)("an own stat that may not be read is refused", () => {
  const linux = machine({ [OWN_STAT]: "" });
  chmodSync(join(root, OWN_STAT), 0);
  expect(() => linux.startOf(process.pid)).toThrow(RefusedFact);
});

// A guard reads its own start in each look of its stop, which goes on without it.
test("an own stat that fails to be read this time is not told, as that of any other process", () => {
  const linux = machine({});
  unreadable(OWN_STAT);
  expect(linux.startOf(process.pid)).toBeUndefined();
});

test
  .skipIf(ROOT_USER)
  .each(["/proc/meminfo", "/proc/self/status", "/sys/fs/cgroup/cgroup.controllers"])(
  "a %s that may not be read is refused, not asked again",
  (name) => {
    const linux = machine(HARDWARE);
    chmodSync(join(root, name), 0);
    expect(() => linux.hardware()).toThrow(RefusedFact);
  },
);

test("a file of the machine that fails to be read this time is no refusal", () => {
  const linux = machine({});
  unreadable("/proc/meminfo");
  expect(() => linux.hardware()).toThrow(NoAnswer);
  expect(() => linux.hardware()).not.toThrow(RefusedFact);
});
