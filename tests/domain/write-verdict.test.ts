import { expect, test } from "bun:test";
import { firstOf, reasonOf, type WriteVerdict } from "../../src/domain/write-verdict.ts";

test.each<[WriteVerdict[], WriteVerdict]>([
  [["unknown", "refused"], "refused"],
  [["held", "refused"], "refused"],
  [["unknown", "held"], "held"],
  [["unknown", "unknown"], "unknown"],
  [[], "unknown"],
])("of %p the one to tell is %s", (verdicts, told) => {
  expect(firstOf(verdicts)).toBe(told);
});

test("only a verdict that says why has words", () => {
  expect([reasonOf("refused"), reasonOf("held"), reasonOf("unknown")]).toEqual([
    "cannot be written",
    "held by another process",
    undefined,
  ]);
});
