import { expect, test } from "bun:test";
import { awakeSince, hasLasted, spanBetween } from "../../src/domain/awake.ts";

const SECOND = 1000;

test("a span is told by each clock, and neither goes below 0", () => {
  const from = { wall: 10_000, awake: 500 };
  expect(spanBetween(from, { wall: 70_000, awake: 2500 })).toEqual({ wall: 60_000, awake: 2000 });
  expect(spanBetween(from, { wall: 9_000, awake: 100 })).toEqual({ wall: 0, awake: 0 });
});

test("the awake time since a stamp is known, or unknown when the stamp is missing", () => {
  expect([awakeSince(500, 2500), awakeSince(null, 2500)]).toEqual([2000, null]);
});

test.each([
  ["before the time", 500, 500 + SECOND - 1, false],
  ["at the time", 500, 500 + SECOND, true],
  ["after the time", 500, 500 + 5 * SECOND, true],
  ["with no stamp, whatever the time: in doubt it has passed", null, 0, true],
])("%s", (_, stamp, awake, passed) => {
  expect(hasLasted(stamp, awake, SECOND)).toBe(passed);
});
