import { describe, expect, test } from "bun:test";
import type { Span } from "../../src/domain/awake.ts";
import type { End } from "../../src/domain/end.ts";
import { PassedThrough } from "../../src/domain/exits.ts";
import {
  countsSleep,
  type Finished,
  medianOf,
  memoryHeld,
  outcomeOf,
  percentile,
  summarize,
  teaches,
  unnamedLeads,
} from "../../src/domain/history.ts";
import { HOUR } from "../../src/domain/units.ts";

/** A span measured on the awake clock: its calendar time is far above, as a sleeping machine's is. */
const awake = (ms: number): Span => ({ wall: ms + 10_000_000, awake: ms });
/** A span of a row that has no awake time: only the calendar told it. */
const calendar = (ms: number): Span => ({ wall: ms, awake: null });

const job = (given: Partial<Finished> = {}): Finished => ({
  class: "tests",
  lane: "small",
  outcome: "passed",
  waited: awake(0),
  ran: awake(1000),
  peak: 0.4,
  estimate: 0.5,
  ...given,
});

test.each([
  [{ end: "exited", status: PassedThrough.exited(0) }, "passed"],
  [{ end: "exited", status: PassedThrough.exited(3) }, "failed"],
  [{ end: "too long" }, "time limit"],
  [{ end: "stopped" }, "stopped"],
  [{ end: "unwatched" }, "stopped"],
  [{ end: "runaway", threshold: 14, span: 60_000 }, "runaway"],
] as const)("%o ends as %s", (result, outcome) => {
  expect(outcomeOf(result)).toBe(outcome);
});

/** One end of every kind: a kind that is not listed here does not compile. */
const EVERY_END: Record<End["end"], End> = {
  exited: { end: "exited", status: PassedThrough.exited(0) },
  "too long": { end: "too long" },
  stopped: { end: "stopped" },
  unwatched: { end: "unwatched" },
  runaway: { end: "runaway", threshold: 14, span: 60_000 },
};

test("only the ends that show what a command needs teach the estimate: a stop or a runaway does not", () => {
  expect(
    Object.values(EVERY_END)
      .filter(teaches)
      .map(({ end }) => end),
  ).toEqual(["exited", "too long"]);
});

test("a percentile is a value that was seen, and 0 when nothing was", () => {
  const values = [10, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  expect([50, 90, 100].map((share) => percentile(values, share))).toEqual([5, 9, 10]);
  expect(percentile([], 90)).toBe(0);
  expect(medianOf([])).toBeNull();
  expect(medianOf([3, 1, 2])).toBe(2);
});

describe("a day", () => {
  test("says how long each lane waited, in the median and for 9 in 10", () => {
    const waits = [0, 0, 0, 0, 0, 0, 0, 0, 0, 9000];
    const day = summarize([
      ...waits.map((waited) => job({ waited: awake(waited) })),
      job({ lane: "large", waited: awake(60_000) }),
    ]);
    const [small, large] = day.lanes;
    expect(small?.waited).toEqual({ total: 9000, median: 0, ninetieth: 0 });
    expect(large?.waited).toEqual({ total: 60_000, median: 60_000, ninetieth: 60_000 });
    expect(day.total.waited).toEqual({ total: 69_000, median: 0, ninetieth: 9000 });
  });

  test("a pass that saved a run is counted apart, never as a run nor as a wait", () => {
    const day = summarize([
      job({ waited: awake(100) }),
      job({ outcome: "kept", waited: awake(5000), ran: awake(30_000), peak: null }),
      job({ outcome: "kept", waited: awake(5000), ran: null, peak: null }),
    ]);
    expect(day.total).toMatchObject({ runs: 1, kept: 2, saved: 30_000 });
    expect(day.total.waited).toEqual({ total: 100, median: 100, ninetieth: 100 });
    expect(day.total.under).toBe(0);
  });

  test("tells the runs seen above what was expected, and not the stopped ones", () => {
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

  test("leaves the peak of a runaway out of the peaks and of the runs seen above what was expected", () => {
    const day = summarize([
      job({ peak: 0.6, estimate: 0.5 }),
      job({ peak: 40, estimate: 0.5, outcome: "runaway" }),
    ]);
    expect(day.total).toMatchObject({ runs: 2, under: 1 });
    expect(day.total.peak.largest).toBe(0.6);
  });

  test("the share of runs above their estimate has the measured runs below it, not every run", () => {
    const { total } = summarize([
      job({ peak: 0.6, estimate: 0.5 }),
      job({ peak: 0.7, estimate: 0.5, outcome: "failed" }),
      job({ peak: null }),
      job({ peak: 9, estimate: 0.5, outcome: "stopped" }),
      job({ peak: 9, estimate: 0.5, outcome: "stopped" }),
      job({ peak: 40, estimate: 0.5, outcome: "runaway" }),
      job({ outcome: "kept", peak: null }),
    ]);
    // Two stopped and one that ran away: neither count can be taken for the other.
    expect(total).toMatchObject({ runs: 6, measured: 2, under: 2, ranAway: 1 });
    // The run time is that of every run, a stopped one included, and of no pass.
    expect(total.ran.total).toBe(6000);
  });

  test("lists the classes, the one that held most memory first, not the busiest", () => {
    const day = summarize([
      job({ class: "often" }),
      job({ class: "often" }),
      job({ class: "often" }),
      job({ class: "long", ran: awake(60_000) }),
    ]);
    expect(day.classes.map((one) => [one.class, one.runs])).toEqual([
      ["long", 1],
      ["often", 3],
    ]);
  });

  test("lists by name the classes that held as much", () => {
    const day = summarize([job({ class: "second" }), job({ class: "first" })]);
    expect(day.classes.map((one) => one.class)).toEqual(["first", "second"]);
  });

  test("an empty day is empty, not wrong", () => {
    expect(summarize([]).total).toMatchObject({ runs: 0, kept: 0, peak: { largest: null } });
  });

  test("runs with no measure have no memory figure, never 0", () => {
    const { total } = summarize([job({ peak: null })]);
    expect(total.peak).toEqual({ median: null, largest: null });
    expect(total.estimate).toEqual({ median: null });
  });
});

test("the wait of the passes that followed another run is told apart from the waits of runs", () => {
  const day = summarize([
    job({ waited: awake(100) }),
    job({ outcome: "kept", waited: awake(4000), ran: null, peak: null }),
  ]);
  expect(day.total.keptWaited).toEqual({ median: 4000, ninetieth: 4000 });
  expect(day.total.waited.ninetieth).toBe(100);
});

test("the usual run time is the median, and the estimate of runs that showed their peak", () => {
  const day = summarize([
    ...[100, 200, 300, 400, 1000].map((ran) => job({ ran: awake(ran) })),
    job({ outcome: "stopped", estimate: 9, ran: awake(300) }),
    job({ outcome: "stopped", estimate: 9, ran: awake(300) }),
    job({ outcome: "stopped", estimate: 9, ran: awake(300) }),
    job({ outcome: "stopped", estimate: 9, ran: awake(300) }),
    job({ outcome: "stopped", estimate: 9, ran: awake(300) }),
    job({ outcome: "stopped", estimate: 9, ran: awake(300) }),
  ]);
  expect(day.total.ran.median).toBe(300);
  expect(day.total.estimate.median).toBe(0.5);
});

describe("the memory a run held", () => {
  const hour = { estimate: 4, peak: 1, ran: awake(HOUR) };

  test("is what was booked, not its peak, for the awake time it ran", () => {
    expect(memoryHeld(job(hour))).toBe(4);
  });

  test("counts a run that was stopped or ran away: it held the room", () => {
    for (const outcome of ["failed", "time limit", "stopped", "runaway"] as const)
      expect(memoryHeld(job({ ...hour, outcome }))).toBe(4);
  });

  test("is nothing for a pass, which did not run, and for a run that never started", () => {
    expect(memoryHeld(job({ ...hour, outcome: "kept" }))).toBe(0);
    expect(memoryHeld(job({ ...hour, ran: null }))).toBe(0);
  });

  test("goes by the calendar for a row with no awake time", () => {
    expect(memoryHeld(job({ ...hour, ran: calendar(2 * HOUR) }))).toBe(8);
  });

  test("adds up by lane, by class and for all", () => {
    const day = summarize([
      job(hour),
      job({ ...hour, lane: "large", class: "check" }),
      job({ ...hour, outcome: "kept" }),
    ]);
    expect(day.total.held).toBe(8);
    expect(day.lanes.map((lane) => lane.held)).toEqual([4, 4]);
    expect(day.classes.map((one) => one.held)).toEqual([4, 4]);
  });
});

test.each([
  ["far above the next class", { other: 4, tests: 2 }, true],
  ["alone", { other: 1 }, true],
  ["first, not by far", { other: 3, tests: 2 }, false],
  ["behind the class of a rule", { tests: 9, other: 1 }, false],
] as const)("the commands no rule describes, %s, lead: %s", (_, held, leads) => {
  const day = summarize(
    Object.entries(held).map(([name, estimate]) => job({ class: name, estimate })),
  );
  expect(unnamedLeads(day.classes)).toBe(leads);
});

test("a day that held nothing has no leader", () => {
  expect(unnamedLeads(summarize([job({ class: "other", ran: null })]).classes)).toBe(false);
  expect(unnamedLeads(summarize([]).classes)).toBe(false);
});

describe("rows that have no awake time", () => {
  const rows = [
    job({ waited: awake(10), ran: awake(100) }),
    job({ waited: calendar(40), ran: awake(200) }),
    job({ waited: awake(10), ran: calendar(900) }),
    job({ outcome: "kept", waited: calendar(2), ran: calendar(5000), peak: null }),
    job({ outcome: "kept", waited: awake(2), ran: awake(7), peak: null }),
  ];

  test("count the sleep of the machine, and say so: a partial row is one of them", () => {
    expect(rows.map(countsSleep)).toEqual([false, true, true, true, false]);
    expect(summarize(rows).total.older).toBe(3);
  });

  test("are in the times by their calendar time, as no other number tells them", () => {
    expect(summarize(rows).total).toMatchObject({
      runs: 3,
      kept: 2,
      saved: 5007,
      waited: { total: 60, median: 10, ninetieth: 40 },
      ran: { total: 1200, median: 200 },
    });
  });

  test("a row whose usual time is unknown counts for nothing in what the passes saved", () => {
    const day = summarize([job({ outcome: "kept", waited: awake(1), ran: null, peak: null })]);
    expect(day.total).toMatchObject({ older: 0, saved: 0 });
  });
});
