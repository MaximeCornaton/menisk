import { expect, test } from "bun:test";
import { runsOf } from "../../src/domain/runs.ts";

test("runs of neighbours that are alike, the order kept", () => {
  expect(runsOf(["a", "a", "b", "a"], (before, item) => before === item)).toEqual([
    ["a", "a"],
    ["b"],
    ["a"],
  ]);
});

test("nothing gives no run", () => {
  expect(runsOf([], () => true)).toEqual([]);
});
