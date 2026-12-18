import { describe, expect, test } from "bun:test";
import { CLAUDE_CODE } from "../../src/adapters/agents/claude.ts";
import {
  BASIC_INFORMATION,
  BELOW_NORMAL_PRIORITY_CLASS,
  coresOf,
  creationOf,
  hasEnded,
  lowerThan,
  MEMORY_COUNTERS,
  machineOf,
  mayBeCut,
  outlivedRoot,
  PERFORMANCE,
  parentFrom,
  parentIfOlder,
  pidsOf,
  privateBytes,
  programName,
  whyNoHandle,
} from "../../src/adapters/windows/parse.ts";
import { pressureOfRoom, worstOf } from "../../src/domain/room.ts";
import { sessionOf } from "../../src/domain/session.ts";

// No Windows ran these: the bytes are laid out as the 64-bit structures of Microsoft Learn say.
const bytes = (size: number, write: (view: DataView) => void) => {
  const array = new Uint8Array(size);
  write(new DataView(array.buffer));
  return array;
};

describe("the list of processes", () => {
  test("a DWORD each, only what was written", () => {
    const list = new Uint32Array([0, 4, 812, 9999, 7777]);
    expect(pidsOf(new Uint8Array(list.buffer), 16)).toEqual([0, 4, 812, 9999]);
  });

  test("a list that fills its buffer may be cut: ask again with more room", () => {
    expect(mayBeCut(4096, 4096)).toBe(true);
    expect(mayBeCut(4092, 4096)).toBe(false);
  });
});

describe("a process that ended", () => {
  test("only a signaled process object has ended: a timeout is a process that lives", () => {
    expect(hasEnded(0x00000000)).toBe(true);
    expect(hasEnded(0x00000102)).toBe(false);
    expect(hasEnded(0xffffffff)).toBe(false);
  });
});

describe("the parent of a process", () => {
  const information = bytes(BASIC_INFORMATION.size, (view) => {
    view.setBigUint64(32, 5120n, true); // UniqueProcessId
    view.setBigUint64(BASIC_INFORMATION.parent, 4242n, true);
  });

  test("is InheritedFromUniqueProcessId, not the pid itself", () => {
    expect(parentFrom(information)).toBe(4242);
  });

  test("is the parent only if it was created before the child", () => {
    expect(parentIfOlder(4242, 100n, 200n)).toBe(4242);
  });

  test("a pid given again to a later process is no parent", () => {
    expect(parentIfOlder(4242, 300n, 200n)).toBe(0);
    expect(parentIfOlder(4242, 200n, 200n)).toBe(0);
  });

  test("a parent that cannot be told is no parent: it is never taken for one to stop", () => {
    expect(parentIfOlder(4242, undefined, 200n)).toBe(0);
  });
});

test("the start is the creation FILETIME, first of the four times", () => {
  const time = bytes(8, (view) => view.setBigUint64(0, 133_500_000_000_000_000n, true));
  expect(creationOf(time).toString()).toBe("133500000000000000");
});

describe("the memory of a process", () => {
  test("is its private bytes: not the working set, which leaves out what was paged out", () => {
    const counters = bytes(MEMORY_COUNTERS.size, (view) => {
      view.setBigUint64(16, 111n, true); // WorkingSetSize
      view.setBigUint64(56, 222n, true); // PagefileUsage
      view.setBigUint64(MEMORY_COUNTERS.privateUsage, 4_000_000_000n, true);
    });
    expect(privateBytes(counters)).toBe(4_000_000_000);
  });
});

describe("the cores", () => {
  /** A record: Relationship, Size, then a payload that is none of our business. */
  const record = (relationship: number, size: number) =>
    bytes(size, (view) => {
      view.setUint32(0, relationship, true);
      view.setUint32(4, size, true);
    });
  const join = (...records: Uint8Array[]) => new Uint8Array(Buffer.concat(records));

  test("one for each record of a core, whatever the size of the records between them", () => {
    const records = join(record(0, 48), record(2, 64), record(0, 56), record(3, 80), record(0, 48));
    expect(coresOf(records, records.length)).toBe(3);
  });

  test("only what was written counts", () => {
    const records = join(record(0, 48), record(0, 48));
    expect(coresOf(records, 48)).toBe(1);
  });

  test("a record without a size is no list of records: no answer, never an endless loop", () => {
    expect(coresOf(new Uint8Array(96), 96)).toBe(0);
  });
});

describe("the machine", () => {
  const information = (commitTotal: bigint) =>
    bytes(PERFORMANCE.size, (view) => {
      view.setBigUint64(PERFORMANCE.commitTotal, commitTotal, true);
      view.setBigUint64(PERFORMANCE.commitLimit, 6_000_000n, true);
      view.setBigUint64(PERFORMANCE.physicalTotal, 4_000_000n, true);
      view.setBigUint64(PERFORMANCE.physicalAvailable, 1_000_000n, true);
      view.setBigUint64(PERFORMANCE.pageSize, 4096n, true);
    });

  test("counts are pages: bytes are pages times the page size", () => {
    const { memory, physical, commit } = machineOf(information(2_000_000n));
    expect(memory).toBe(4_000_000 * 4096);
    expect(physical).toEqual({ size: 4_000_000 * 4096, left: 1_000_000 * 4096 });
    expect(commit).toEqual({ size: 6_000_000 * 4096, left: 4_000_000 * 4096 });
  });

  test("a commit above its soft limit leaves nothing, never less than nothing", () => {
    expect(machineOf(information(6_500_000n)).commit.left).toBe(0);
  });

  test("it is the commit that makes the pressure when the physical memory is wide", () => {
    const { physical, commit } = machineOf(information(5_800_000n));
    expect(pressureOfRoom(physical)).toBe("normal");
    expect(pressureOfRoom(commit)).toBe("critical");
    expect(worstOf([pressureOfRoom(physical), pressureOfRoom(commit)])).toBe("critical");
  });
});

describe("the name of a program", () => {
  test("is told as POSIX systems tell it, so one pattern names an agent everywhere", () => {
    expect(programName("C:\\Users\\a\\.local\\bin\\claude.exe")).toBe(
      "C:/Users/a/.local/bin/claude",
    );
    expect(programName("C:\\Program Files\\nodejs\\NODE.EXE")).toBe("C:/Program Files/nodejs/NODE");
  });

  test("the session of a command is found through Windows paths", () => {
    const named = (pid: number, parent: number, path: string) => ({
      pid,
      parent,
      path: programName(path),
    });
    const processes = [
      named(1, 0, "C:\\Windows\\explorer.exe"),
      named(10, 1, "C:\\Users\\a\\.local\\bin\\claude.exe"),
      named(11, 10, "C:\\Program Files\\Git\\usr\\bin\\bash.exe"),
      named(12, 11, "C:\\Program Files\\Git\\usr\\bin\\bash.exe"),
    ];
    expect(sessionOf(processes, 12, (path) => CLAUDE_CODE.processes.test(path))).toBe(10);
  });
});

describe("the priority while a process is created", () => {
  test("a normal process is lowered to below normal", () => {
    expect(lowerThan(0x20)).toBe(BELOW_NORMAL_PRIORITY_CLASS);
    expect(lowerThan(0x8000)).toBe(BELOW_NORMAL_PRIORITY_CLASS);
  });

  test("one that is already low, or unknown, is left: never raised", () => {
    expect(lowerThan(0x40)).toBeUndefined();
    expect(lowerThan(BELOW_NORMAL_PRIORITY_CLASS)).toBeUndefined();
    expect(lowerThan(0)).toBeUndefined();
  });
});

describe("a process that Windows will not open", () => {
  test("lives: only ERROR_INVALID_PARAMETER (no such pid) and the like mean it has ended", () => {
    expect(whyNoHandle(5)).toBe("denied");
    expect(whyNoHandle(87)).toBe("gone");
    expect(whyNoHandle(0)).toBe("gone");
  });

  // The System process (pid 4) cannot be opened by a user: it lives, so the place of its like is never freed.
  test.skipIf(process.platform !== "win32")("is told from a pid that nobody has", async () => {
    const { system } = await import("../../src/adapters/system.ts");
    expect(system.startOf(4)).toBeDefined();
    expect(system.startOf(2 ** 22 - 4)).toBeUndefined();
  });
});

describe("what outlived a root that has ended", () => {
  const root = { pid: 100, born: 1000n };

  test("is what it created, once the root's pid belongs to nobody", () => {
    expect(outlivedRoot(root, undefined, 100, 1500n)).toBe(true);
  });

  test("is not a process that started before the root: the pid was another's then", () => {
    expect(outlivedRoot(root, undefined, 100, 900n)).toBe(false);
  });

  test("is not the child of another process that holds the pid now: a pid given again", () => {
    expect(outlivedRoot(root, 2000n, 100, 2500n)).toBe(false);
  });

  test("is not a child of another parent", () => {
    expect(outlivedRoot(root, undefined, 101, 1500n)).toBe(false);
  });
});
