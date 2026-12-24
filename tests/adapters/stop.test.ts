import { expect, test } from "bun:test";
import { climb, FORCE_LANDS_WITHIN } from "../../src/adapters/stop.ts";
import type { StopSteps } from "../../src/domain/end-of-place.ts";
import { type TestClock, testClock } from "../support.ts";

const HOUR = 3_600_000;
const GRACE = 1_000;
/** What one look of a test lets the machine run. */
const PER_LOOK = 250;

/**
 * What a stop does of a job that never ends: the first look is the ask, each look after runs `PER_LOOK` of the grace,
 * then of the wait of the force, and each look of that wait forces what it finds.
 */
const FORCES = FORCE_LANDS_WITHIN / PER_LOOK;
const STUBBORN = { asked: 1, forced: FORCES, looks: 1 + GRACE / PER_LOOK + FORCES };

/** A stop of a job that never ends by itself: every look finds it held and lets the machine run `PER_LOOK`. */
function stubborn(machine: TestClock, between: (machine: TestClock) => void) {
  const seen = { asked: 0, forced: 0, looks: 0 };
  return {
    seen,
    steps: {
      look() {
        seen.looks += 1;
        machine.run(PER_LOOK);
        between(machine);
        return [1];
      },
      ask() {
        seen.asked += 1;
      },
      force() {
        seen.forced += 1;
      },
      keep() {},
    },
  };
}

test("a stop forces what is held once the grace is run, however the calendar moved meanwhile", async () => {
  const moves = [
    (machine: TestClock) => machine.setCalendar(HOUR),
    (machine: TestClock) => machine.setCalendar(-HOUR),
    (machine: TestClock) => machine.sleep(HOUR),
  ];
  for (const between of moves) {
    const machine = testClock();
    const { seen, steps } = stubborn(machine, between);
    await climb(steps, GRACE, machine);
    expect(seen).toMatchObject(STUBBORN);
  }
});

test("a stop under a lost awake clock waits the grace of its own time, not of the calendar", async () => {
  const machine = testClock();
  machine.lose();
  const { seen, steps } = stubborn(machine, (one) => one.setCalendar(HOUR));
  await climb(steps, GRACE, machine);
  expect(seen).toMatchObject(STUBBORN);
});

test("what ends before the grace is not forced", async () => {
  const machine = testClock();
  let held = [1];
  const forced: number[][] = [];
  await climb(
    {
      look: () => held,
      ask: () => {
        held = [];
      },
      force: (left) => forced.push([...left]),
      keep: () => {},
    },
    GRACE,
    machine,
  );
  expect(forced).toEqual([]);
});

test("a stop is over once what it forced is gone, and forces what a later look finds", async () => {
  const machine = testClock();
  // The KILL of the first lands late, and a process it started just before is found meanwhile.
  const looks = [[1], [1], [1, 2], [2], []];
  let at = 0;
  const forced: number[][] = [];
  await climb(
    {
      look: () => looks[Math.min(at++, looks.length - 1)] ?? [],
      ask: () => {},
      force: (held) => forced.push([...held]),
      keep: () => {},
    },
    0,
    machine,
  );
  expect(forced).toEqual([[1], [1, 2], [2]]);
  expect(at).toBe(looks.length);
});

test("a stop keeps what it has done after each look and before the signal made from it", async () => {
  const machine = testClock();
  const acts: (string | StopSteps)[] = [];
  let held = [1];
  await climb(
    {
      look: () => {
        acts.push("look");
        return held;
      },
      keep: (stop) => acts.push(stop),
      ask: () => acts.push("ask"),
      force: () => {
        acts.push("force");
        held = [];
      },
    },
    0,
    machine,
  );
  const asked = expect.anything();
  const unforced = { asked, forced: null };
  const forced = { asked, forced: expect.anything() };
  expect(acts).toEqual([
    ...["look", unforced, "ask"],
    // The first look of the force, the force written before it is given, then the look that finds nothing.
    ...["look", unforced, forced, "force"],
    ...["look", forced],
  ]);
});

test("what a stop is not to wait for is not forced, and does not hold it", async () => {
  const machine = testClock();
  let forced = 0;
  const isLeft = await climb(
    {
      look: () => [1],
      keep: () => {},
      ask: () => {},
      force: () => {
        forced += 1;
      },
      left: () => false,
    },
    GRACE,
    machine,
  );
  expect([forced, isLeft]).toEqual([0, false]);
});

test("a stop says that something was still there when the wait of its force was over", async () => {
  const machine = testClock();
  const { steps } = stubborn(machine, () => {});
  expect(await climb(steps, GRACE, machine)).toBe(true);
});
