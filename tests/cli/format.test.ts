import { expect, test } from "bun:test";
import { duration } from "../../src/cli/format.ts";

test.each([
  [999, "0:00"],
  [75_000, "1:15"],
  [3_599_000, "59:59"],
  [7_205_000, "2:00:05"],
])("%d ms reads %s", (milliseconds, text) => {
  expect(duration(milliseconds)).toBe(text);
});
