import { describe, expect, test } from "bun:test";
import {
  elapsed,
  type Finished,
  outcomeOf,
  percentile,
  summarize,
  usual,
} from "../../src/domain/history.ts";

const job = (given: Partial<Finished> = {}): Finished => ({
  class: "tests",
  lane: "small",
  outcome: "passed",
  waited: 0,
  ran: 1000,
  peak: 0.4,
  estimate: 0.5,
  ...given,
});

test.each([
  [{ end: "exited", exitCode: 0 }, "passed"],
  [{ end: "exited", exitCode: 3 }, "failed"],
  [{ end: "too long" }, "time limit"],
  [{ end: "stopped" }, "stopped"],
] as const)("%o ends as %s", (result, outcome) => {
  expect(outcomeOf(result)).toBe(outcome);
});

test("a percentile is a value that was seen, and 0 when nothing was", () => {
  const values = [10, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  expect([50, 90, 100].map((share) => percentile(values, share))).toEqual([5, 9, 10]);
  expect(percentile([], 90)).toBe(0);
  expect(usual([])).toBeNull();
  expect(usual([3, 1, 2])).toBe(2);
});

describe("a day", () => {
  test("says how long each lane waited, in the median and for 9 in 10", () => {
    const waits = [0, 0, 0, 0, 0, 0, 0, 0, 0, 9000];
    const day = summarize([
      ...waits.map((waited) => job({ waited })),
      job({ lane: "large", waited: 60_000 }),
    ]);
    const [small, large] = day.lanes;
    expect(small?.waited).toEqual({ median: 0, ninetieth: 0 });
    expect(large?.waited).toEqual({ median: 60_000, ninetieth: 60_000 });
    expect(day.total.waited).toEqual({ median: 0, ninetieth: 9000 });
  });

  test("a pass that saved a run is counted apart, never as a run nor as a wait", () => {
    const day = summarize([
      job({ waited: 100 }),
      job({ outcome: "kept", waited: 5000, ran: 30_000, peak: null }),
      job({ outcome: "kept", waited: 5000, ran: null, peak: null }),
    ]);
    expect(day.total).toMatchObject({ runs: 1, kept: 2, saved: 30_000 });
    expect(day.total.waited.ninetieth).toBe(100);
    expect(day.total.under).toBe(0);
  });

  test("tells the runs that needed more memory than expected, and not the stopped ones", () => {
    const day = summarize([
      job({ peak: 0.6, estimate: 0.5 }),
      job({ peak: 0.5, estimate: 0.5 }),
      job({ peak: 9, estimate: 0.5, outcome: "stopped" }),
      job({ peak: 0.2, estimate: 0.5, outcome: "failed" }),
    ]);
    expect(day.total).toMatchObject({ runs: 4, under: 1 });
    expect(day.total.peak.largest).toBe(0.6);
    expect(day.total.estimate.median).toBe(0.5);
  });

  test("lists the classes, the busiest first", () => {
    const day = summarize([job({ class: "b" }), job({ class: "a" }), job({ class: "a" })]);
    expect(day.classes.map((one) => [one.class, one.runs])).toEqual([
      ["a", 2],
      ["b", 1],
    ]);
  });

  test("an empty day is empty, not wrong", () => {
    expect(summarize([]).total).toMatchObject({ runs: 0, kept: 0, peak: { largest: 0 } });
  });
});

test("a clock set back gives no negative time", () => {
  expect([elapsed(10, 25), elapsed(25, 10)]).toEqual([15, 0]);
});

test("the wait of the passes that followed another run is told apart from the waits of runs", () => {
  const day = summarize([
    job({ waited: 100 }),
    job({ outcome: "kept", waited: 4000, ran: null, peak: null }),
  ]);
  expect(day.total.keptWaited).toEqual({ median: 4000, ninetieth: 4000 });
  expect(day.total.waited.ninetieth).toBe(100);
});

test("the usual run time is the median, and the estimate of runs that showed their peak", () => {
  const day = summarize([
    ...[100, 200, 300, 400, 1000].map((ran) => job({ ran })),
    job({ outcome: "stopped", estimate: 9, ran: 300 }),
    job({ outcome: "stopped", estimate: 9, ran: 300 }),
    job({ outcome: "stopped", estimate: 9, ran: 300 }),
    job({ outcome: "stopped", estimate: 9, ran: 300 }),
    job({ outcome: "stopped", estimate: 9, ran: 300 }),
    job({ outcome: "stopped", estimate: 9, ran: 300 }),
  ]);
  expect(day.total.ran.median).toBe(300);
  expect(day.total.estimate.median).toBe(0.5);
});

test("rows with no awake time are counted, and are in none of the times", () => {
  const day = summarize([
    job({ waited: 10, ran: 100 }),
    job({ waited: null, ran: null }),
    job({ outcome: "kept", waited: null, ran: 5000 }),
    job({ outcome: "kept", waited: 2, ran: 7 }),
  ]);
  expect(day.total).toMatchObject({
    older: 2,
    runs: 2,
    kept: 2,
    saved: 7,
    waited: { median: 10, ninetieth: 10 },
    ran: { median: 100 },
  });
});
