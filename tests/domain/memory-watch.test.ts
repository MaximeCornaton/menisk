import { describe, expect, test } from "bun:test";
import type { Reading } from "../../src/domain/awake.ts";
import {
  LONGEST_PAUSE,
  memoryWatch,
  pauseAfterLook,
  RUNAWAY_SHARE,
  SHORTEST_PAUSE,
  SUSTAINED_FOR,
} from "../../src/domain/memory-watch.ts";
import type { Pressure } from "../../src/domain/queue.ts";
import { HOUR, SECOND } from "../../src/domain/units.ts";
import { readingAt } from "../support.ts";

const CEILING = 8;
/** GB a runaway uses: above the share of CEILING. */
const FOOTPRINT = 20;
const THRESHOLD = CEILING * RUNAWAY_SHARE;

const told = (gb: number, complete = true) => ({ gb, complete });

/** A watch whose ceiling is CEILING GB, and what it was asked: the pressure and the clock. */
function watched(pressure: () => Pressure | undefined = () => "warning") {
  const asked = { pressure: 0, now: 0 };
  const watch = memoryWatch({
    ceiling: () => CEILING,
    pressure: () => {
      asked.pressure += 1;
      return pressure();
    },
  });
  // What its making asked is not of a sample.
  asked.pressure = 0;
  return {
    watch,
    asked,
    sample: (seconds: number, footprint: number | undefined, complete = true) =>
      watch.sample(footprint === undefined ? undefined : told(footprint, complete), () => {
        asked.now += 1;
        return readingAt(seconds * SECOND);
      }),
  };
}

test.each([
  ["nothing", 0, SHORTEST_PAUSE],
  ["what a small program costs", 2, SHORTEST_PAUSE],
  ["what 2 GB cost on a machine of GitHub", 30, 1_500],
  ["more than the longest pause allows for", 200, LONGEST_PAUSE],
])(
  "after a look that took %s, a long command waits in proportion for the next",
  (_, took, pause) => {
    expect(pauseAfterLook(took, HOUR)).toBeCloseTo(pause);
  },
);

test.each([
  ["has just started", 0, SHORTEST_PAUSE],
  ["has run for 2 seconds", 2 * SECOND, SHORTEST_PAUSE],
  ["has run for 8 seconds", 8 * SECOND, 1_000],
  ["has run for an hour", HOUR, LONGEST_PAUSE],
])(
  "a command that %s has an eighth of that time unseen at most, whatever a look costs",
  (_, ran, pause) => {
    expect(pauseAfterLook(HOUR, ran)).toBeCloseTo(pause);
  },
);

test.each([
  ["a sum that is not complete", 1, false],
  ["a measure that was not read", undefined, true],
])("%s stays said of the run, whatever comes after it, and at any height", (_, gb, complete) => {
  const { watch, sample } = watched();
  sample(0, FOOTPRINT);
  expect(watch.complete).toBe(true);
  sample(1, gb, complete);
  sample(2, FOOTPRINT + 1);
  expect([watch.peak, watch.complete]).toEqual([FOOTPRINT + 1, false]);
});

describe("a runaway", () => {
  test("is a command above the share of the memory, under pressure, for the whole span, counted in time and not in samples", () => {
    const { sample } = watched();
    expect(sample(0, FOOTPRINT)).toBeUndefined();
    expect(sample(30, FOOTPRINT)).toBeUndefined();
    expect(sample(61, FOOTPRINT)).toEqual({ threshold: THRESHOLD, span: 61 * SECOND });
  });

  test("is not one when many samples come inside less than the span", () => {
    const { sample } = watched();
    const STEP = 245;
    const found = Array.from({ length: 240 }, (_, n) => sample((n * STEP) / SECOND, FOOTPRINT));
    expect(found.every((one) => one === undefined)).toBe(true);
    expect(SUSTAINED_FOR).toBeGreaterThan(239 * STEP);
  });

  test("needs more than the share: exactly at it is not above", () => {
    const at = watched();
    at.sample(0, THRESHOLD);
    expect(at.sample(61, THRESHOLD)).toBeUndefined();
    const above = watched();
    above.sample(0, THRESHOLD + 0.01);
    expect(above.sample(61, THRESHOLD + 0.01)).toBeDefined();
  });

  test("needs the pressure not to be normal, and ends with a pressure that is not read", () => {
    const calm = watched(() => "normal");
    calm.sample(0, FOOTPRINT);
    expect(calm.sample(61, FOOTPRINT)).toBeUndefined();
    const blind = watched(() => undefined);
    blind.sample(0, FOOTPRINT);
    expect(blind.sample(61, FOOTPRINT)).toBeUndefined();
  });

  test("a pressure that fails to be read, by whatever failure, is an unread one: it ends the span and throws nothing", () => {
    let readable = true;
    const { watch, sample } = watched(() => {
      if (!readable) throw new Error("the system broke");
      return "warning";
    });
    sample(0, FOOTPRINT);
    readable = false;
    expect(sample(30, FOOTPRINT)).toBeUndefined();
    readable = true;
    expect(sample(61, FOOTPRINT)).toBeUndefined();
    expect(sample(121, FOOTPRINT)).toEqual({ threshold: THRESHOLD, span: 60 * SECOND });
    expect(watch.peak).toBe(FOOTPRINT);
  });

  test("a ceiling that fails to be read, by whatever failure, is an unknown one: nothing is judged, the peak is kept, and it is asked once", () => {
    let asked = 0;
    const watch = memoryWatch({
      ceiling: () => {
        asked += 1;
        throw new Error("the system broke");
      },
      pressure: () => "warning",
    });
    for (const seconds of [0, 61, 122]) {
      expect(watch.sample(told(1000), () => readingAt(seconds * SECOND))).toBeUndefined();
    }
    expect(watch.peak).toBe(1000);
    expect(asked).toBe(1);
  });

  test("a critical pressure counts as a warning one", () => {
    const { sample } = watched(() => "critical");
    sample(0, FOOTPRINT);
    expect(sample(61, FOOTPRINT)).toBeDefined();
  });

  test("one sample under the share starts the span again", () => {
    const { sample } = watched();
    sample(0, FOOTPRINT);
    sample(30, FOOTPRINT);
    sample(31, THRESHOLD - 1);
    sample(32, FOOTPRINT);
    expect(sample(61, FOOTPRINT)).toBeUndefined();
    expect(sample(93, FOOTPRINT)).toEqual({ threshold: THRESHOLD, span: 61 * SECOND });
  });

  test("a measure that was not read starts the span again: a doubtful reading stops nothing", () => {
    const { sample } = watched();
    sample(0, FOOTPRINT);
    sample(30, undefined);
    expect(sample(61, FOOTPRINT)).toBeUndefined();
  });

  test("a sleep of the machine is not time above the share", () => {
    const { watch } = watched();
    watch.sample(told(FOOTPRINT), () => readingAt(0));
    const slept: Reading = { ...readingAt(SECOND), wall: readingAt(0).wall + HOUR };
    expect(watch.sample(told(FOOTPRINT), () => slept)).toBeUndefined();
  });

  test("takes its share and its span as parameters, the constants being their defaults", () => {
    const watch = memoryWatch({
      ceiling: () => 1,
      pressure: () => "warning",
      share: 2,
      sustained: 500,
    });
    watch.sample(told(3), () => readingAt(0));
    expect(watch.sample(told(3), () => readingAt(500))).toEqual({ threshold: 2, span: 500 });
  });
});

describe("what it asks", () => {
  test("never asks the pressure at or under the memory, and reads the clock only to date the peak", () => {
    const { sample, asked } = watched();
    sample(0, 3);
    sample(1, CEILING);
    sample(2, 3);
    sample(3, CEILING);
    sample(4, undefined);
    expect(asked).toEqual({ pressure: 0, now: 2 });
  });

  test("asks the pressure once per sample above the memory, and the clock once", () => {
    const { sample, asked } = watched();
    sample(0, CEILING + 1);
    sample(1, FOOTPRINT);
    expect(asked).toEqual({ pressure: 2, now: 2 });
  });

  test("reads the clock to date the peak alone when the pressure is normal", () => {
    const { sample, asked } = watched(() => "normal");
    sample(0, FOOTPRINT);
    sample(1, FOOTPRINT);
    expect(asked).toEqual({ pressure: 2, now: 1 });
  });
});

describe("the peak and the strain", () => {
  test("the peak is dated by a look near it, which a little more does not move, and by none before a look saw memory", () => {
    const { watch, sample } = watched();
    sample(0, undefined);
    sample(1, 0);
    expect(watch.peakedAt).toBeUndefined();
    sample(2, 3);
    sample(3, 5);
    sample(4, 5);
    sample(5, 5.4);
    sample(6, 4);
    sample(7, undefined);
    expect([watch.peak, watch.peakedAt]).toEqual([5.4, readingAt(3 * SECOND)]);
    sample(8, 6);
    expect([watch.peak, watch.peakedAt]).toEqual([6, readingAt(8 * SECOND)]);
  });

  test("the peak is the most any measure showed, and 0 before one was read", () => {
    const { watch, sample } = watched();
    expect(watch.peak).toBe(0);
    sample(0, 3);
    sample(1, 5);
    sample(2, undefined);
    sample(3, 4);
    expect(watch.peak).toBe(5);
  });

  test("the strain is the longest span above the memory with the pressure not normal, whatever the share", () => {
    const { watch, sample } = watched();
    sample(0, CEILING + 1);
    sample(10, CEILING + 1);
    sample(11, 3);
    sample(20, CEILING + 1);
    sample(24, CEILING + 1);
    expect(watch.strain().above).toBe(10 * SECOND);
  });

  test("a long strain under the share is no runaway", () => {
    const { sample } = watched();
    sample(0, CEILING + 1);
    expect(sample(600, CEILING + 1)).toBeUndefined();
  });

  test("the pressure at the peak is the one felt when the peak was reached", () => {
    let felt: Pressure = "warning";
    const { watch, sample } = watched(() => felt);
    sample(0, 20);
    felt = "critical";
    sample(1, 30);
    felt = "normal";
    sample(2, 25);
    expect(watch.strain().pressureAtPeak).toBe("critical");
  });

  test("the pressure at a peak under the memory is not known: it was not asked", () => {
    const { watch, sample, asked } = watched();
    sample(0, 5);
    expect(watch.strain()).toEqual({ above: 0, pressureAtPeak: undefined });
    expect(asked.pressure).toBe(0);
  });

  test("a pressure that cannot be read at the peak is not known either", () => {
    const { watch, sample } = watched(() => undefined);
    sample(0, 30);
    expect(watch.strain().pressureAtPeak).toBeUndefined();
  });
});

test("where the machine does not tell the memory at which it kills, the watch keeps the peak and judges nothing", () => {
  const never = () => {
    throw new Error("nothing is asked where nothing is judged");
  };
  const watch = memoryWatch({ ceiling: () => undefined, pressure: never });
  expect(watch.sample(told(500), () => readingAt(0))).toBeUndefined();
  expect([watch.peak, watch.peakedAt]).toEqual([500, readingAt(0)]);
  expect(watch.strain()).toEqual({ above: 0, pressureAtPeak: undefined });
});

test("a watch is guarded when its ceiling is read and its pressure can be", () => {
  const pressure = (): Pressure => "warning";
  const failing = () => {
    throw new Error("it is not told this time");
  };
  expect(memoryWatch({ ceiling: () => CEILING, pressure }).guarded).toBe(true);
  expect(memoryWatch({ ceiling: () => undefined, pressure }).guarded).toBe(false);
  expect(memoryWatch({ ceiling: failing, pressure }).guarded).toBe(false);
  expect(memoryWatch({ ceiling: () => CEILING, pressure: failing }).guarded).toBe(true);
  expect(memoryWatch({ ceiling: () => CEILING, pressure: () => undefined }).guarded).toBe(false);
});
