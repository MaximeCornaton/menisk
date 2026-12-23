import { expect, test } from "bun:test";
import { loopOf } from "../../src/cli/terminal/loop.ts";
import { at } from "../support.ts";
import { until } from "../until.ts";

const EVERY = 5;
/** Long enough for a reading that should not begin to begin: a slow machine makes it miss a fault, never invent one. */
const SETTLES = EVERY * 10;
/** A wait that no test outlasts: a reading that began after it would be a reading that waited. */
const NEVER = 60_000;

/** Readings that end when the test says so, never by the clock: what is in flight is known at every step. */
function heldReadings() {
  const begun: PromiseWithResolvers<void>[] = [];
  return {
    began: () => begun.length,
    read: () => {
      const held = Promise.withResolvers<void>();
      begun.push(held);
      return held.promise;
    },
    end: (number: number) => at(begun, number - 1).resolve(),
    fail: (number: number) => at(begun, number - 1).reject(new Error("no")),
  };
}

const nothing = () => {};

test("pausing and resuming in the middle of a reading never makes a second loop", async () => {
  const readings = heldReadings();
  const loop = loopOf(readings.read, nothing, EVERY, nothing);
  loop.start();
  loop.stop();
  loop.start();
  loop.stop();
  loop.start();
  await Bun.sleep(SETTLES);
  expect(readings.began()).toBe(1);
  readings.end(1);
  await until(() => readings.began() === 2);
  await Bun.sleep(SETTLES);
  expect(readings.began()).toBe(2);
  loop.stop();
});

test("a stopped loop does not begin a reading after the one in flight", async () => {
  const readings = heldReadings();
  const loop = loopOf(readings.read, nothing, EVERY, nothing);
  loop.start();
  loop.stop();
  readings.end(1);
  await Bun.sleep(SETTLES);
  expect(readings.began()).toBe(1);
});

test("a reading that throws stops the loop and is told", async () => {
  const told: unknown[] = [];
  let began = 0;
  const loop = loopOf(
    () => {
      began++;
      throw new Error("no");
    },
    nothing,
    EVERY,
    (error) => told.push(error),
  );
  loop.start();
  await until(() => told.length > 0);
  await Bun.sleep(SETTLES);
  expect(began).toBe(1);
  expect(told).toHaveLength(1);
});

test.each(["end", "fail"] as const)(
  "a reading in flight when the loop is stopped is shown to no one and fails no one (%s)",
  async (ending) => {
    const outcomes: string[] = [];
    const readings = heldReadings();
    const loop = loopOf(
      readings.read,
      () => outcomes.push("shown"),
      EVERY,
      () => outcomes.push("failed"),
    );
    loop.start();
    loop.stop();
    readings[ending](1);
    await Bun.sleep(SETTLES);
    expect(outcomes).toEqual([]);
  },
);

test("a reading that ends while the loop runs is shown, and again after a stop and a start", async () => {
  let shown = 0;
  const loop = loopOf(nothing, () => shown++, EVERY, nothing);
  loop.start();
  await until(() => shown > 0);
  loop.stop();
  const before = shown;
  loop.start();
  await until(() => shown > before);
  loop.stop();
});

test("a reading in flight across a stop and a start is dropped, and the run that follows reads again at once", async () => {
  let shown = 0;
  const readings = heldReadings();
  const loop = loopOf(readings.read, () => shown++, NEVER, nothing);
  loop.start();
  loop.stop();
  loop.start();
  readings.end(1);
  // At once, not after the wait, which no test outlasts.
  await until(() => readings.began() === 2);
  expect(shown).toBe(0);
  readings.end(2);
  await until(() => shown === 1);
  loop.stop();
});
