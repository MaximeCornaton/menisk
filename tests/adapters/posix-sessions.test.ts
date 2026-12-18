import { describe, expect, test } from "bun:test";
import {
  insideOf,
  type Place,
  Roster,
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

describe("what a job held, from one look to the next", () => {
  test("a member stays after its parent ended, while it is the process that was seen", () => {
    const { reads, put, table } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    put(12, 12, 12, 11, 120);
    const roster = new Roster();
    expect(
      roster
        .look(reads, LEADER)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 11, 12]);
    table.delete(11);
    put(12, 12, 12, 1, 120);
    expect(
      roster
        .look(reads, LEADER)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 12]);
  });

  test("a number that another process has now is forgotten", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 10, 10, 110);
    const roster = new Roster();
    roster.look(reads, LEADER);
    put(11, 99, 99, 1, 500);
    expect(roster.look(reads, LEADER).map(({ pid }) => pid)).toEqual([10]);
  });

  test("a member that appears after the first look is added", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    const roster = new Roster();
    expect(roster.look(reads, LEADER).map(({ pid }) => pid)).toEqual([10]);
    put(13, 10, 10, 10, 130);
    expect(
      roster
        .look(reads, LEADER)
        .map(({ pid }) => pid)
        .sort(),
    ).toEqual([10, 13]);
  });

  test("the group is read again at each look, never kept", () => {
    const { reads, put } = machine();
    put(10, 10, 10, 1, 100);
    put(11, 10, 11, 10, 110);
    const roster = new Roster();
    expect(roster.groups(reads, LEADER).sort()).toEqual([10, 11]);
    put(11, 10, 12, 10, 110);
    expect(roster.groups(reads, LEADER).sort()).toEqual([10, 12]);
  });
});
