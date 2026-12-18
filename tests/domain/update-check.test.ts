import { expect, test } from "bun:test";
import { CHECK_EVERY, isDue } from "../../src/domain/update-check.ts";

const NOW = 1_800_000_000_000;

test("it asks when it never did", () => {
  expect(isDue(null, NOW)).toBe(true);
});

test("it does not ask again before a day has passed", () => {
  expect(isDue(NOW, NOW)).toBe(false);
  expect(isDue(NOW - CHECK_EVERY + 1, NOW)).toBe(false);
});

test("it asks again after a day", () => {
  expect(isDue(NOW - CHECK_EVERY, NOW)).toBe(true);
  expect(isDue(NOW - 3 * CHECK_EVERY, NOW)).toBe(true);
});

test("a time that has not come yet, the clock being set back, does not silence it", () => {
  expect(isDue(NOW + 1, NOW)).toBe(true);
});
