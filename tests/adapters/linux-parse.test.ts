import { describe, expect, test } from "bun:test";
import {
  hasEnded,
  parseAllowedCpus,
  parseAnonymous,
  parseBytes,
  parseCgroup,
  parseCpuMax,
  parseInactiveFile,
  parseMeminfo,
  parseRollup,
  parseStall,
  parseStat,
  parseStatus,
  pressureOf,
  pressureOfStall,
  roomOfCgroup,
  withoutDeleted,
} from "../../src/adapters/linux/parse.ts";
import { present } from "../../src/domain/present.ts";

// Text as the kernel writes it (proc(5), the PSI and cgroup v2 documents of the kernel).
const STAT_INIT =
  "1 (systemd) S 0 1 1 0 -1 4194560 28990 1264012 118 7033 230 183 8962 3996 20 0 1 0 22 175173632 3482 18446744073709551615 1 1 0 0 0 0 671173123 4096 1260 0 0 0 17 3 0 0 0 0 0 0 0 0 0 0 0 0 0\n";
const STAT_ZOMBIE =
  "4242 (sleep) Z 4000 4242 4000 34816 4000 4228096 90 0 0 0 0 0 0 0 20 0 1 0 987654 0 0 18446744073709551615 0 0 0 0 0 0 0 0 0 0 0 0 17 1 0 0 0 0 0\n";
const STAT_AWKWARD_NAME =
  "777 (a (b) c d) R 55 777 55 0 -1 4194304 10 0 0 0 1 1 0 0 20 0 4 0 31337 1000 10 18446744073709551615 0 0 0 0 0 0 0 0 0 0 0 0 17 0 0 0 0 0 0\n";

const ROLLUP = `55a1b2c00000-7ffd5b5ff000 ---p 00000000 00:00 0                          [rollup]
Rss:               11204 kB
Pss:                4851 kB
Pss_Dirty:          3096 kB
Pss_Anon:           2956 kB
Pss_File:           1895 kB
Pss_Shmem:             0 kB
Shared_Clean:       7364 kB
Shared_Dirty:          0 kB
Private_Clean:         0 kB
Private_Dirty:      3840 kB
Referenced:        11204 kB
Anonymous:          3840 kB
LazyFree:              0 kB
AnonHugePages:         0 kB
ShmemPmdMapped:        0 kB
FilePmdMapped:         0 kB
Shared_Hugetlb:        0 kB
Private_Hugetlb:       0 kB
Swap:                800 kB
SwapPss:             600 kB
Locked:                0 kB
`;

const STATUS = `Name:\tbun
State:\tS (sleeping)
VmPeak:\t 1234567 kB
VmRSS:\t   30000 kB
RssAnon:\t   20000 kB
VmSwap:\t    2000 kB
Threads:\t8
Cpus_allowed_list:\t0-3,8
`;

const MEMINFO = `MemTotal:       16384000 kB
MemFree:         1024000 kB
MemAvailable:    8192000 kB
Buffers:          102400 kB
`;

const PSI = `some avg10=12.34 avg60=3.00 avg300=0.50 total=987654
full avg10=0.00 avg60=0.00 avg300=0.00 total=123
`;

describe("/proc/<pid>/stat", () => {
  test("the parent, the group, the session and the start of a process", () => {
    expect(parseStat(STAT_INIT)).toEqual({
      state: "S",
      parent: 0,
      group: 1,
      session: 1,
      start: "22",
    });
  });

  test("a name with spaces and parentheses does not shift the fields", () => {
    expect(parseStat(STAT_AWKWARD_NAME)).toEqual({
      state: "R",
      parent: 55,
      group: 777,
      session: 55,
      start: "31337",
    });
  });

  test("a zombie has ended, a sleeping process has not", () => {
    expect(hasEnded(present(parseStat(STAT_ZOMBIE), "stat of a zombie"))).toBe(true);
    expect(hasEnded(present(parseStat(STAT_INIT), "stat of init"))).toBe(false);
  });

  test("a line cut short says nothing", () => {
    expect(parseStat("")).toBeUndefined();
    expect(parseStat("12 (sh) S 1 12")).toBeUndefined();
  });
});

describe("memory of a process", () => {
  test("the proportional size and what was swapped, never the resident size", () => {
    expect(parseRollup(ROLLUP)).toBe((4851 + 600) * 1024);
  });

  test("a rollup without them says nothing", () => {
    expect(parseRollup("Rss: 11204 kB\n")).toBeUndefined();
    expect(parseRollup("")).toBeUndefined();
  });

  test("the resident size and the swap, when there is no rollup", () => {
    expect(parseStatus(STATUS)).toBe((30000 + 2000) * 1024);
  });

  test("its own pages alone, those swapped with them: no page of a file, no shared memory", () => {
    const status =
      "VmRSS:\t30000 kB\nRssAnon:\t20000 kB\nRssFile:\t9000 kB\nRssShmem:\t1000 kB\nVmSwap:\t2000 kB\n";
    expect(parseAnonymous(status)).toBe((20000 + 2000) * 1024);
    expect(parseAnonymous("RssAnon:\t4 kB\n")).toBe(4 * 1024);
    expect(parseAnonymous("Name:\tkthreadd\n")).toBeUndefined();
  });

  test("a process without memory of its own needs nothing", () => {
    expect(parseStatus("Name:\tkthreadd\nState:\tS (sleeping)\n")).toBe(0);
  });
});

describe("the machine", () => {
  test("its memory and what is available", () => {
    expect(parseMeminfo(MEMINFO)).toEqual({ total: 16384000 * 1024, available: 8192000 * 1024 });
    expect(parseMeminfo("")).toBeUndefined();
  });

  test("the cpus a process may run on", () => {
    expect(parseAllowedCpus(STATUS)).toEqual([0, 1, 2, 3, 8]);
    expect(parseAllowedCpus("Name:\tx\n")).toEqual([]);
  });
});

describe("the cgroup", () => {
  test("its folders, from the root down", () => {
    expect(parseCgroup("0::/user.slice/user-1000.slice/session-3.scope\n")).toEqual([
      "user.slice",
      "user-1000.slice",
      "session-3.scope",
    ]);
    expect(parseCgroup("0::/\n")).toEqual([]);
    // Hybrid systems list the v1 controllers too: only the line 0:: is cgroup v2.
    expect(parseCgroup("12:memory:/old\n0::/new\n")).toEqual(["new"]);
    expect(parseCgroup("12:memory:/old\n")).toBeUndefined();
  });

  test("a limit is a number, or max, or nothing", () => {
    expect(parseBytes("4294967296\n")).toBe(4294967296);
    expect(parseBytes("max\n")).toBeUndefined();
    expect(parseBytes("")).toBeUndefined();
    expect(parseCpuMax("200000 100000\n")).toBe(2);
    expect(parseCpuMax("50000 100000\n")).toBe(0.5);
    expect(parseCpuMax("max 100000\n")).toBeUndefined();
    expect(parseCpuMax("")).toBeUndefined();
  });
});

describe("pressure", () => {
  test("the stall of memory.pressure", () => {
    expect(parseStall(PSI)).toEqual({ some: 12.34, full: 0 });
    expect(parseStall("")).toBeUndefined();
  });

  test("a tenth of the time waiting is a warning, all tasks waiting a tenth is critical", () => {
    expect(pressureOfStall({ some: 9.9, full: 0 })).toBe("normal");
    expect(pressureOfStall({ some: 10, full: 0 })).toBe("warning");
    expect(pressureOfStall({ some: 30, full: 9.9 })).toBe("warning");
    expect(pressureOfStall({ some: 30, full: 10 })).toBe("critical");
  });

  const room = (size: number, left: number) => ({ size, left });
  const calm = { some: 0, full: 0 };

  test("what is left counts, with or without a stall: under a tenth warns, under a twentieth is critical", () => {
    const of = (left: number) => pressureOf({ stalls: [calm], rooms: [room(100, left)] });
    expect(of(10)).toBe("normal");
    expect(of(9)).toBe("warning");
    expect(of(5)).toBe("warning");
    expect(of(4)).toBe("critical");
    expect(pressureOf({ stalls: [], rooms: [room(100, 4)] })).toBe("critical");
  });

  test("the worst of the machine, of every limit and of every stall", () => {
    const wide = room(64, 40);
    expect(pressureOf({ stalls: [calm, calm], rooms: [wide, room(16, 8)] })).toBe("normal");
    // A container at 15.9 of 16 GB on a machine that has plenty.
    expect(pressureOf({ stalls: [calm], rooms: [wide, roomOfCgroup(16, 15.9, 0)] })).toBe(
      "critical",
    );
    // The own cgroup waits while the machine does not.
    expect(pressureOf({ stalls: [calm, { some: 80, full: 60 }], rooms: [wide] })).toBe("critical");
    expect(pressureOf({ stalls: [calm, { some: 12, full: 0 }], rooms: [wide] })).toBe("warning");
    // 16 GB with 2% available and a quiet PSI.
    expect(pressureOf({ stalls: [calm], rooms: [room(16, 0.32)] })).toBe("critical");
  });

  test("a cgroup gives back its unused file pages before it is full", () => {
    expect(roomOfCgroup(16, 15.9, 4)).toEqual({ size: 16, left: 4.1 });
    expect(roomOfCgroup(16, 17, 0)).toEqual({ size: 16, left: 0 });
    expect(parseInactiveFile("anon 10\ninactive_file 4096\nactive_file 8\n")).toBe(4096);
    expect(parseInactiveFile("")).toBeUndefined();
  });
});

describe("withoutDeleted", () => {
  test("strips the mark of the kernel and only at the end", () => {
    expect(withoutDeleted("/a/b (deleted)")).toBe("/a/b");
    expect(withoutDeleted("/a/b")).toBe("/a/b");
    expect(withoutDeleted("/a (deleted)/b")).toBe("/a (deleted)/b");
  });
});
