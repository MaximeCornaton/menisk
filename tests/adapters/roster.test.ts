import { expect, test } from "bun:test";
import { Roster } from "../../src/adapters/roster.ts";

// What a job held, from one look to the next, from a table of starts that a test changes in between.
function table() {
  const starts = new Map<number, string>();
  return { starts, roster: new Roster((pid) => starts.get(pid)) };
}

test("a process stays after what found it is gone, while it is the process that was seen", () => {
  const { starts, roster } = table();
  starts.set(11, "a");
  starts.set(12, "b");
  expect(roster.note([11, 12])).toEqual([11, 12]);
  starts.delete(11);
  expect(roster.note([])).toEqual([12]);
});

test("a number that another process has now is forgotten, and not signalled for it", () => {
  const { starts, roster } = table();
  starts.set(11, "a");
  roster.note([11]);
  starts.set(11, "later");
  expect(roster.note([])).toEqual([]);
});

test("a process found after the first look is added, one that has ended is never", () => {
  const { starts, roster } = table();
  starts.set(10, "a");
  expect(roster.note([10])).toEqual([10]);
  starts.set(13, "c");
  expect(roster.note([13, 14])).toEqual([10, 13]);
});
