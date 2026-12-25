import { expect, test } from "bun:test";
import { streak } from "../../src/domain/streak.ts";
import { HOUR } from "../../src/domain/units.ts";
import { readingAt } from "../support.ts";

test("tells how long a condition has held since its first reading", () => {
  const held = streak();
  expect(held.observe(readingAt(1_000))).toBe(0);
  expect(held.observe(readingAt(1_700))).toBe(700);
  expect(held.observe(readingAt(4_000))).toBe(3_000);
});

test("a reading where it does not hold ends the streak, and the longest is kept", () => {
  const held = streak();
  held.observe(readingAt(0));
  held.observe(readingAt(5_000));
  expect(held.observe(undefined)).toBe(0);
  expect(held.observe(readingAt(6_000))).toBe(0);
  expect(held.observe(readingAt(7_000))).toBe(1_000);
  expect(held.longest).toBe(5_000);
});

test("a sleep of the machine adds nothing: the awake clock counts, not the calendar", () => {
  const held = streak();
  held.observe(readingAt(0));
  const after = readingAt(2_000);
  expect(held.observe({ ...after, wall: after.wall + HOUR, local: after.local + HOUR })).toBe(
    2_000,
  );
});

test("without an awake clock it counts the time this process ran", () => {
  const held = streak();
  held.observe({ ...readingAt(0), awake: null });
  expect(held.observe({ ...readingAt(3_000), awake: null, wall: readingAt(0).wall })).toBe(3_000);
});
