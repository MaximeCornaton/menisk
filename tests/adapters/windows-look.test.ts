import { describe, expect, test } from "bun:test";
import { identityOf } from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import { type Processes, SnapshotReader, windowsLook } from "../../src/adapters/windows/look.ts";
import {
  FIRST_SNAPSHOT,
  PROCESS_RECORD,
  type ProcessRecord,
  STATUS_INFO_LENGTH_MISMATCH,
  startText,
} from "../../src/adapters/windows/parse.ts";
import { bun, WAIT } from "../children.ts";
import { onWindows } from "../platform.ts";

const BORN = 133_500_000_000_000_000n;
const entry = (pid: number, parent = 0, born = BORN + BigInt(pid)): ProcessRecord => ({
  pid,
  parent,
  born,
  privateBytes: pid * 1000,
  threads: 1,
});

/** A system that lists `alive`, and a count of the lists it was asked. */
function machineOf(...alive: ProcessRecord[]) {
  const living = [...alive];
  let lists = 0;
  const read = (): Processes => {
    lists += 1;
    return new Map(living.map((each) => [each.pid, each]));
  };
  return {
    look: () => windowsLook(read, (pid) => `program of ${pid}`),
    lists: () => lists,
    start: (each: ProcessRecord) => living.push(each),
    end: (pid: number) =>
      living.splice(
        living.findIndex((each) => each.pid === pid),
        1,
      ),
  };
}

describe("a look at the processes of Windows", () => {
  test("every question of a look is answered from one list, read at the first of them", () => {
    const machine = machineOf(entry(1), entry(2, 1));
    const look = machine.look();
    expect(machine.lists()).toBe(0);
    look.processes();
    look.startOf(1);
    look.memoryOf(2);
    look.processes();
    expect(machine.lists()).toBe(1);
  });

  test("a look never sees what happened after its list: the next look does", () => {
    const machine = machineOf(entry(1));
    const first = machine.look();
    first.startOf(1);
    machine.start(entry(2));
    machine.end(1);
    expect(first.startOf(2)).toBeUndefined();
    expect(first.startOf(1)).toBeDefined();
    const next = machine.look();
    expect(next.startOf(2)).toBeDefined();
    expect(next.startOf(1)).toBeUndefined();
    expect(machine.lists()).toBe(2);
  });

  test("a process made just before a look is found by it, with no second list", () => {
    const machine = machineOf(entry(1));
    machine.look().startOf(1);
    machine.start(entry(2));
    const look = machine.look();
    expect(look.startOf(2)).toBe(startText(BORN + 2n));
    expect(machine.lists()).toBe(2);
  });

  test("the start is the text of its FILETIME, memory its private bytes, and a process that ended has neither", () => {
    const look = machineOf(entry(7)).look();
    expect(look.startOf(7)).toBe(startText(BORN + 7n));
    expect(look.memoryOf(7)).toBe(7000);
    expect(look.startOf(8)).toBeUndefined();
    expect(look.memoryOf(8)).toBe(0);
    expect(look.pathOf(7)).toBe("program of 7");
  });

  test("a parent that started before its child, or in the same tick, is its parent", () => {
    const look = machineOf(entry(1, 0, 100n), entry(2, 1, 200n), entry(3, 1, 100n)).look();
    expect(look.processes()).toContainEqual({ pid: 2, parent: 1 });
    expect(look.processes()).toContainEqual({ pid: 3, parent: 1 });
  });

  test("a parent that started after its child is a pid given again, and is no parent, even by one tick", () => {
    const look = machineOf(entry(1, 0, 201n), entry(2, 1, 200n)).look();
    expect(look.processes()).toContainEqual({ pid: 2, parent: 0 });
  });

  test("a parent that cannot be told is no parent: it is never taken for one to stop", () => {
    const look = machineOf(entry(2, 9, 200n)).look();
    expect(look.processes()).toEqual([{ pid: 2, parent: 0 }]);
  });
});

describe("the reader of the snapshot", () => {
  /** What the system call returns, a signed 32-bit number, for a buffer that is too small and for a refusal. */
  const TOO_SMALL = STATUS_INFO_LENGTH_MISMATCH | 0;
  const ACCESS_DENIED = 0xc0000022 | 0;
  const NOT_LISTED = "does not list the processes";
  /** A system call that asks for `sizes` in turn, then succeeds; it records the size of each buffer it was given. */
  function callOf(sizes: number[]) {
    const given: number[] = [];
    const remaining = [...sizes];
    return {
      given,
      query(bytes: Uint8Array, needed: Uint32Array): number {
        given.push(bytes.length);
        const wants = remaining.shift();
        if (wants === undefined) return 0;
        needed[0] = wants;
        return TOO_SMALL;
      },
    };
  }

  test("a buffer that is too small grows to what is needed, with a margin, and is asked again", () => {
    const call = callOf([3 * FIRST_SNAPSHOT]);
    new SnapshotReader(call.query).read();
    expect(call.given).toHaveLength(2);
    expect(call.given[0]).toBe(FIRST_SNAPSHOT);
    expect(call.given[1]).toBeGreaterThan(3 * FIRST_SNAPSHOT);
  });

  test("the size that fitted is kept: the next read asks once", () => {
    const call = callOf([3 * FIRST_SNAPSHOT]);
    const reader = new SnapshotReader(call.query);
    reader.read();
    const asked = call.given.length;
    reader.read();
    expect(call.given).toHaveLength(asked + 1);
    expect(call.given.at(-1)).toBe(call.given.at(-2));
  });

  test("a size that Windows reported as 0 never shrinks the buffer", () => {
    const call = callOf([0]);
    new SnapshotReader(call.query).read();
    expect(call.given[1]).toBeGreaterThan(FIRST_SNAPSHOT);
  });

  test("a list that does not stop growing, or a refusal, is no answer", () => {
    expect(() => new SnapshotReader(() => TOO_SMALL).read()).toThrow(NOT_LISTED);
    expect(() => new SnapshotReader(() => ACCESS_DENIED).read()).toThrow(NOT_LISTED);
  });

  test("the records of the buffer are the processes, by pid", () => {
    const call = (bytes: Uint8Array) => {
      const view = new DataView(bytes.buffer);
      view.setUint32(PROCESS_RECORD.threads, 1, true);
      view.setBigUint64(PROCESS_RECORD.pid, 42n, true);
      return 0;
    };
    expect([...new SnapshotReader(call).read().keys()]).toEqual([42]);
  });
});

describe.skipIf(!onWindows)("the processes that Windows lists", () => {
  test("a command started just before a look is found by it", () => {
    system.look().processes();
    const child = Bun.spawn(bun(WAIT), { stdout: "ignore", stderr: "ignore" });
    try {
      expect(identityOf(child.pid)?.pid).toBe(child.pid);
    } finally {
      child.kill();
    }
  });

  // A stop that decides who it ends from the start of the list must read the same value as the system call that
  // it ends with: when they differ, every end fails closed and nothing is stopped.
  test("the creation time of the snapshot is the one GetProcessTimes tells, for a live child", async () => {
    const { handles } = await import("../../src/adapters/windows/win32.ts");
    const child = Bun.spawn(bun(WAIT), { stdout: "ignore", stderr: "ignore" });
    try {
      const listed = system.look().startOf(child.pid);
      expect(listed).toBeDefined();
      const handle = handles.open(child.pid);
      expect(handle).toBeDefined();
      try {
        expect(handle && handles.createdAt(handle)).toBe(listed);
      } finally {
        if (handle !== undefined) handles.close(handle);
      }
    } finally {
      child.kill();
    }
  });
});
