import { describe, expect, spyOn, test } from "bun:test";
import {
  heldIn,
  insideOf,
  type Place,
  type SessionReads,
} from "../../src/adapters/posix/sessions.ts";
import type { Container } from "../../src/domain/container.ts";

// Which processes belong to a job, from a table of processes that a test changes between two looks.
const LEADER: Container = { kind: "session", id: 10, born: "b:100" };

function machine() {
  const table = new Map<number, { place: Place; start: string }>();
  const reads: SessionReads = {
    pids: () => [...table.keys()],
    startOf: (pid) => table.get(pid)?.start,
    placeOf: (pid) => table.get(pid)?.place,
  };
  const put = (pid: number, session: number, group: number, parent: number, ticks: number) =>
    table.set(pid, { place: { session, group, parent }, start: `b:${ticks}` });
  return { table, reads, put };
}

describe("the members of a job by their parents", () => {
  test("a child that started in the same tick as its parent is a member", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    put(12, 12, 12, 11, 110);
    expect(
      insideOf(reads, LEADER)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 11, 12]);
  });

  test("a process that started before the parent it names is not", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    put(12, 12, 12, 11, 109);
    expect(
      insideOf(reads, LEADER)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 11]);
  });
});

describe("what a session holds for its stop", () => {
  test("its groups are read again at each look, never kept", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 11, 10, 110);
    const held = heldIn(reads, LEADER);
    const sent: number[] = [];
    const kill = spyOn(process, "kill").mockImplementation(((pid: number) => {
      sent.push(pid);
      return true;
    }) as typeof process.kill);
    try {
      held.signal("SIGTERM");
      put(11, 10, 12, 10, 110);
      held.signal("SIGTERM");
    } finally {
      kill.mockRestore();
    }
    expect(sent).toEqual([-10, -11, -10, -12]);
  });

  test("a member whose parent ended is still held, and counted as left", () => {
    const { reads, put, table } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    put(12, 12, 12, 11, 120);
    const held = heldIn(reads, LEADER);
    expect(held.left()).toBe(3);
    table.delete(11);
    put(12, 12, 12, 1, 120);
    expect(held.left()).toBe(2);
  });

  test("the process that stops its own session is not counted", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 11, 10, 110);
    expect(heldIn(reads, LEADER, 10).left()).toBe(1);
  });
});
