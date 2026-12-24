import { describe, expect, test } from "bun:test";
import { CLAUDE_CODE } from "../../src/adapters/agents/claude.ts";
import {
  coresOf,
  FIRST_SNAPSHOT,
  grownSnapshot,
  machineOf,
  PERFORMANCE,
  PROCESS_RECORD,
  type ProcessRecord,
  processesOf,
  programName,
  STATUS_ACCESS_DENIED,
  STATUS_INFO_LENGTH_MISMATCH,
  STATUS_MEDIA_WRITE_PROTECTED,
  STATUS_SHARING_VIOLATION,
  STATUS_SUCCESS,
  statusOf,
  verdictOfStatus,
} from "../../src/adapters/windows/parse.ts";
import { pressureOfRoom, pressureOfRooms } from "../../src/domain/room.ts";
import { sessionOf } from "../../src/domain/session.ts";
import type { WriteVerdict } from "../../src/domain/write-verdict.ts";
import { onWindows } from "../platform.ts";

// Laid out by hand, from the offsets of the code and the 64-bit structures of Microsoft Learn: the bytes that
// Windows really wrote are in windows-recorded.test.ts.
const bytes = (size: number, write: (view: DataView) => void) => {
  const array = new Uint8Array(size);
  write(new DataView(array.buffer));
  return array;
};

/** One record of the snapshot, written where Microsoft Learn puts each field. */
const record = (
  { pid, parent, born, privateBytes, threads }: ProcessRecord,
  next: number,
): Uint8Array =>
  bytes(PROCESS_RECORD.size, (view) => {
    view.setUint32(PROCESS_RECORD.next, next, true);
    view.setUint32(PROCESS_RECORD.threads, threads, true);
    view.setBigUint64(PROCESS_RECORD.created, born, true);
    view.setBigUint64(PROCESS_RECORD.pid, BigInt(pid), true);
    view.setBigUint64(PROCESS_RECORD.parent, BigInt(parent), true);
    view.setBigUint64(PROCESS_RECORD.privateBytes, BigInt(privateBytes), true);
  });
const entry = (pid: number, parent: number, threads = 1): ProcessRecord => ({
  pid,
  parent,
  born: 133_500_000_000_000_000n + BigInt(pid),
  privateBytes: pid * 1000,
  threads,
});
const snapshotOf = (...processes: ProcessRecord[]) =>
  new Uint8Array(
    Buffer.concat(
      processes.map((each, n) =>
        record(each, n === processes.length - 1 ? 0 : PROCESS_RECORD.size),
      ),
    ),
  );

describe("the snapshot of the processes", () => {
  test("names each process with its parent, its start and its private bytes", () => {
    expect(processesOf(snapshotOf(entry(4, 0), entry(812, 4)))).toEqual([
      entry(4, 0),
      entry(812, 4),
    ]);
  });

  test("a process with no thread has ended and is only held by a handle: it is not listed", () => {
    expect(processesOf(snapshotOf(entry(4, 0), entry(812, 4, 0), entry(9, 4)))).toEqual([
      entry(4, 0),
      entry(9, 4),
    ]);
  });

  test("follows NextEntryOffset, whatever the size between two records", () => {
    const first = record(entry(4, 0), PROCESS_RECORD.size + 24);
    const second = record(entry(8, 4), 0);
    const gap = new Uint8Array(24);
    expect(
      processesOf(new Uint8Array(Buffer.concat([first, gap, second]))).map(({ pid }) => pid),
    ).toEqual([4, 8]);
  });

  test("a pid is read on its low 32 bits: the field is a pointer-sized HANDLE", () => {
    const high = record({ ...entry(7, 4), pid: 7 }, 0);
    new DataView(high.buffer).setBigUint64(PROCESS_RECORD.pid, (1n << 40n) | 7n, true);
    expect(processesOf(high).map(({ pid }) => pid)).toEqual([7]);
  });

  test("a buffer shorter than one record holds no process", () => {
    expect(processesOf(new Uint8Array(PROCESS_RECORD.size - 1))).toEqual([]);
  });

  test("a status is read as the unsigned number Microsoft writes", () => {
    expect(statusOf(-1073741820)).toBe(STATUS_INFO_LENGTH_MISMATCH);
    expect(statusOf(0)).toBe(0);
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
    expect(pressureOfRooms([], [physical, commit])).toBe("critical");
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

describe("a process that Windows will not open", () => {
  // The System process (pid 4) cannot be opened by a user, and the snapshot reads it all the same.
  test.skipIf(!onWindows)(
    "is read from the snapshot, and a pid that nobody has is not",
    async () => {
      const { system } = await import("../../src/adapters/system.ts");
      const look = system.look();
      const self = look.processes().find(({ pid }) => pid === process.pid);
      expect(look.startOf(4)).toBeDefined();
      expect(look.startOf(2 ** 22 - 4)).toBeUndefined();
      expect(self?.parent).toBeGreaterThan(0);
      expect(look.memoryOf(process.pid)).toBeGreaterThan(0);
    },
  );
});

describe("the buffer of the snapshot, when the list grew while it was read", () => {
  test("it grows to what Windows says it needs, with a margin", () => {
    expect(grownSnapshot(FIRST_SNAPSHOT, 3 * FIRST_SNAPSHOT)).toBeGreaterThan(3 * FIRST_SNAPSHOT);
  });

  test("it never shrinks: a size of 0 that Windows reported keeps the buffer, and grows it", () => {
    expect(grownSnapshot(FIRST_SNAPSHOT, 0)).toBeGreaterThan(FIRST_SNAPSHOT);
    expect(grownSnapshot(FIRST_SNAPSHOT, 1)).toBeGreaterThan(FIRST_SNAPSHOT);
  });
});

test.each<[string, number, WriteVerdict]>([
  ["access denied", STATUS_ACCESS_DENIED, "refused"],
  ["a write-protected medium", STATUS_MEDIA_WRITE_PROTECTED, "refused"],
  ["a sharing violation", STATUS_SHARING_VIOLATION, "held"],
  ["success", STATUS_SUCCESS, "unknown"],
  ["a name that is not found", 0xc0000034, "unknown"],
])("an open for writing that says %s (%i) is %s", (_, status, verdict) => {
  expect(verdictOfStatus(status)).toBe(verdict);
});
