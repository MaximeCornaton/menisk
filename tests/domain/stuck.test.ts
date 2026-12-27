import { expect, test } from "bun:test";
import { isStuck, LONGEST_REPORT, leavingAt } from "../../src/domain/stuck.ts";

const at = (ms: number) => ({ wall: ms, awake: ms, local: ms });
const one = (pid: number, born: string) => ({ pid, born });

test("a program keeps the moment it was first seen leaving, through every look", () => {
  const first = leavingAt([], [one(1, "a")], at(100));
  const second = leavingAt(first, [one(1, "a"), one(2, "b")], at(200));
  expect(leavingAt(second, [one(1, "a"), one(2, "b")], at(300))).toEqual([
    { pid: 1, born: "a", since: at(100) },
    { pid: 2, born: "b", since: at(200) },
  ]);
});

test("one that is gone is forgotten, and a pid given to another program starts again", () => {
  const first = leavingAt([], [one(1, "a"), one(2, "b")], at(100));
  const second = leavingAt(first, [one(1, "c")], at(200));
  expect(second).toEqual([{ pid: 1, born: "c", since: at(200) }]);
});

test("it is stuck from the time no report takes, and not before", () => {
  const leaving = { ...one(1, "a"), since: at(100) };
  expect(isStuck(leaving, at(100 + LONGEST_REPORT - 1))).toBe(false);
  expect(isStuck(leaving, at(100 + LONGEST_REPORT))).toBe(true);
});
