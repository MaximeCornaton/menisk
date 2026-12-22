import { describe, expect, test } from "bun:test";
import { identityOf } from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import type { ProcessRecord } from "../../src/adapters/windows/parse.ts";
import { type Processes, Snapshots } from "../../src/adapters/windows/snapshot.ts";
import { bun, WAIT } from "../children.ts";
import { onWindows } from "../platform.ts";

const entry = (pid: number): ProcessRecord => ({
  pid,
  parent: 0,
  born: 100n + BigInt(pid),
  privateBytes: 0,
  threads: 1,
});

/** A system that lists `alive`, a clock of turns that the test ends by hand, and a count of the lists it was asked. */
function machineOf(...alive: number[]) {
  const living = [...alive];
  const ends: (() => void)[] = [];
  let lists = 0;
  const read = (): Processes => {
    lists += 1;
    return new Map(living.map((pid) => [pid, entry(pid)]));
  };
  const snapshots = new Snapshots(read, (end) => ends.push(end));
  return {
    snapshots,
    lists: () => lists,
    start: (pid: number) => living.push(pid),
    endTurn() {
      for (const end of ends.splice(0)) end();
    },
  };
}

describe("the snapshot of the processes of one turn", () => {
  test("every read of a turn is of one list", () => {
    const machine = machineOf(1, 2);
    machine.snapshots.all();
    machine.snapshots.record(1);
    machine.snapshots.record(2);
    machine.snapshots.all();
    expect(machine.lists()).toBe(1);
  });

  test("the next turn reads the list again, and sees what was started", () => {
    const machine = machineOf(1);
    expect(machine.snapshots.record(2)).toBeUndefined();
    machine.start(2);
    machine.endTurn();
    expect(machine.snapshots.record(2)?.pid).toBe(2);
    expect(machine.lists()).toBe(3);
  });

  test("a list of the processes is not kept past its turn", () => {
    const machine = machineOf(1);
    machine.snapshots.all();
    machine.start(2);
    expect(machine.snapshots.all().has(2)).toBe(false);
    machine.endTurn();
    expect(machine.snapshots.all().has(2)).toBe(true);
  });

  test("a process started within the turn is found: a pid the list does not hold is looked for in a fresh one", () => {
    const machine = machineOf(1);
    machine.snapshots.all();
    machine.start(2);
    expect(machine.snapshots.record(2)?.pid).toBe(2);
    expect(machine.lists()).toBe(2);
    // The fresh list serves the rest of the turn.
    expect(machine.snapshots.all().has(2)).toBe(true);
    expect(machine.snapshots.record(1)?.pid).toBe(1);
    expect(machine.lists()).toBe(2);
  });

  test("a process that is nowhere costs one fresh list, and is not there", () => {
    const machine = machineOf(1);
    machine.snapshots.all();
    expect(machine.snapshots.record(9)).toBeUndefined();
    expect(machine.lists()).toBe(2);
  });
});

describe.skipIf(!onWindows)("the processes that Windows lists", () => {
  test("a command started in the same turn as a read is found at once", () => {
    system.pids();
    const child = Bun.spawn(bun(WAIT), { stdout: "ignore", stderr: "ignore" });
    try {
      expect(identityOf(child.pid)?.pid).toBe(child.pid);
    } finally {
      child.kill();
    }
  });
});
