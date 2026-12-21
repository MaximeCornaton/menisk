import { expect, test } from "bun:test";
import { loopOf } from "../../src/cli/terminal/loop.ts";

const EVERY = 5;
const SLOW = 40;

/** A reading that takes SLOW milliseconds, and says how many run at once and how many began. */
function slowReading() {
  const seen = { inFlight: 0, most: 0, began: 0 };
  const read = async () => {
    seen.began++;
    seen.most = Math.max(seen.most, ++seen.inFlight);
    await Bun.sleep(SLOW);
    seen.inFlight--;
  };
  return { seen, read };
}

test("pausing and resuming in the middle of a reading never makes a second loop", async () => {
  const { seen, read } = slowReading();
  const loop = loopOf(
    read,
    () => {},
    EVERY,
    () => {},
  );
  loop.start();
  await Bun.sleep(SLOW / 2);
  loop.stop();
  loop.start();
  loop.stop();
  loop.start();
  await Bun.sleep(SLOW * 6);
  loop.stop();
  await Bun.sleep(SLOW * 2);
  expect(seen.most).toBe(1);
  // One reading at a time, each followed by one wait: about one every SLOW + EVERY milliseconds.
  expect(seen.began).toBeLessThanOrEqual(8);
  const stopped = seen.began;
  await Bun.sleep(SLOW * 3);
  expect(seen.began).toBe(stopped);
});

test("a stopped loop does not begin a reading after the one in flight", async () => {
  const { seen, read } = slowReading();
  const loop = loopOf(
    read,
    () => {},
    EVERY,
    () => {},
  );
  loop.start();
  await Bun.sleep(SLOW / 2);
  loop.stop();
  await Bun.sleep(SLOW * 3);
  expect(seen.began).toBe(1);
});

test("a reading that throws stops the loop and is told", async () => {
  const told: unknown[] = [];
  let began = 0;
  const loop = loopOf(
    () => {
      began++;
      throw new Error("no");
    },
    () => {},
    EVERY,
    (error) => told.push(error),
  );
  loop.start();
  await Bun.sleep(SLOW);
  expect(began).toBe(1);
  expect(told).toHaveLength(1);
});

test("a reading that ends after the loop was stopped is shown to no one and fails no one", async () => {
  const outcomes: string[] = [];
  for (const reading of ["ends", "throws"]) {
    const loop = loopOf(
      async () => {
        await Bun.sleep(SLOW);
        if (reading === "throws") throw new Error("no");
      },
      () => outcomes.push("shown"),
      EVERY,
      () => outcomes.push("failed"),
    );
    loop.start();
    await Bun.sleep(SLOW / 2);
    loop.stop();
    await Bun.sleep(SLOW * 2);
  }
  expect(outcomes).toEqual([]);
});

test("a reading that ends while the loop runs is shown, and again after a stop and a start", async () => {
  const shown: number[] = [];
  const loop = loopOf(
    () => {},
    () => shown.push(shown.length),
    EVERY,
    () => {},
  );
  loop.start();
  await Bun.sleep(EVERY * 2);
  loop.stop();
  const before = shown.length;
  expect(before).toBeGreaterThan(0);
  loop.start();
  await Bun.sleep(EVERY * 2);
  loop.stop();
  expect(shown.length).toBeGreaterThan(before);
});

test("a reading in flight across a stop and a start is dropped, and the run that follows reads again at once", async () => {
  const shown: number[] = [];
  let began = 0;
  let current = 0;
  const loop = loopOf(
    async () => {
      const mine = ++began;
      await Bun.sleep(SLOW);
      current = mine;
    },
    () => shown.push(current),
    EVERY,
    () => {},
  );
  loop.start();
  await Bun.sleep(SLOW / 2);
  loop.stop();
  loop.start();
  await Bun.sleep(SLOW * 2.5);
  loop.stop();
  // The first reading ended during the second run, and was not shown: what shows is from the second reading.
  expect(shown[0]).toBe(2);
  expect(shown).not.toContain(1);
});

test("the run that follows a dropped reading reads again at once, not after the wait", async () => {
  // A wait that no test outlasts: a reading that began after it would be a reading that waited.
  const NEVER = 60_000;
  let began = 0;
  const loop = loopOf(
    async () => {
      began++;
      await Bun.sleep(SLOW);
    },
    () => {},
    NEVER,
    () => {},
  );
  loop.start();
  await Bun.sleep(SLOW / 2);
  loop.stop();
  loop.start();
  await Bun.sleep(SLOW * 2.5);
  loop.stop();
  expect(began).toBe(2);
});
