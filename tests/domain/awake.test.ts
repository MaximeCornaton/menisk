import { expect, test } from "bun:test";
import { duration, elapsed, elapsedHere, lasted, spanBetween } from "../../src/domain/awake.ts";
import { HOUR } from "../../src/domain/units.ts";

/** Far apart on purpose: a number read from the wrong clock is off by years. */
const FROM = { wall: 1_800_000_000_000, awake: 100_000_000, local: 5_000 };

test("elapsed never goes below 0", () => {
  expect([elapsed(10, 70), elapsed(70, 10)]).toEqual([60, 0]);
});

test.each([
  [
    "both known, the machine slept",
    FROM.awake,
    FROM.awake + 2_000,
    HOUR,
    { wall: HOUR, awake: 2_000 },
  ],
  ["both known, no sleep", FROM.awake, FROM.awake + 2_000, 2_000, { wall: 2_000, awake: 2_000 }],
  ["the stamp has no awake time", null, FROM.awake + 2_000, HOUR, { wall: HOUR, awake: null }],
  ["the reader has no awake time", FROM.awake, null, HOUR, { wall: HOUR, awake: null }],
  ["neither has", null, null, HOUR, { wall: HOUR, awake: null }],
  [
    "the reader started again: its awake time is below the stamp",
    FROM.awake,
    1_000,
    HOUR,
    { wall: HOUR, awake: null },
  ],
  ["the calendar was set back", FROM.awake, FROM.awake + 2_000, -HOUR, { wall: 0, awake: 2_000 }],
])("a span: %s", (_, awakeFrom, awakeTo, wallMs, span) => {
  expect(
    spanBetween(
      { wall: FROM.wall, awake: awakeFrom },
      { wall: FROM.wall + wallMs, awake: awakeTo },
    ),
  ).toEqual(span);
});

test("a span is never filled with the calendar: its awake part is the awake clock or nothing", () => {
  const span = spanBetween(
    { wall: FROM.wall, awake: null },
    { wall: FROM.wall + HOUR, awake: FROM.awake },
  );
  expect(span.awake).toBeNull();
});

test("the number of a span is its awake time when known, its calendar time otherwise", () => {
  expect([
    duration({ wall: HOUR, awake: 2_000 }),
    duration({ wall: HOUR, awake: 0 }),
    duration({ wall: HOUR, awake: null }),
  ]).toEqual([2_000, 0, HOUR]);
});

test.each([
  [
    "awake time on both sides: the sleep is not counted",
    FROM.awake,
    FROM.awake + 2_000,
    HOUR,
    2_000,
  ],
  ["no awake time on the stamp: the calendar", null, FROM.awake + 2_000, HOUR, HOUR],
  ["no awake time on the reader: the calendar", FROM.awake, null, HOUR, HOUR],
  ["a reader that started again: the calendar", FROM.awake, 1_000, HOUR, HOUR],
])("how long ago a stamp was, across processes: %s", (_, awakeFrom, awakeTo, wallMs, expected) => {
  expect(
    lasted({ wall: FROM.wall, awake: awakeFrom }, { wall: FROM.wall + wallMs, awake: awakeTo }),
  ).toBe(expected);
});

const reading = (wallMs: number, awake: number | null, localMs: number) => ({
  wall: FROM.wall + wallMs,
  awake,
  local: FROM.local + localMs,
});

test.each([
  [
    "awake time on both sides, the calendar jumped forward",
    reading(HOUR, FROM.awake + 2_000, 2_000),
    2_000,
  ],
  [
    "awake time on both sides, the calendar jumped back",
    reading(-HOUR, FROM.awake + 2_000, 2_000),
    2_000,
  ],
  ["a clock lost in the span, the calendar jumped forward", reading(HOUR, null, 2_000), 2_000],
  ["a clock lost in the span, the calendar jumped back", reading(-HOUR, null, 2_000), 2_000],
  ["a clock lost in the span, the calendar stayed", reading(2_000, null, 2_000), 2_000],
])("how long this process has waited: %s", (_, now, expected) => {
  expect(elapsedHere(reading(0, FROM.awake, 0), now)).toBe(expected);
});

test("how long this process has waited, with no awake time at the start either: its own time", () => {
  expect(elapsedHere(reading(0, null, 0), reading(HOUR, null, 2_000))).toBe(2_000);
});
