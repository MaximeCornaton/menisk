import { describe, expect, test } from "bun:test";
import { ACT_WAITS, type ActName } from "../../src/domain/acts.ts";
import { DAY } from "../../src/domain/units.ts";
import {
  bucketOf,
  type Counts,
  countedOf,
  dayOf,
  decodeLine,
  encodeLine,
  expiredFiles,
  fileOf,
  filesAsOf,
  type HistogramLine,
  isRecorded,
  LARGEST_BOUND,
  mergedByBudget,
  NO_RECORD,
  OVER,
  outdatedFolders,
  quantileOf,
  RECORD_VERSION,
  shareAbove,
  Tally,
  WAIT_BOUNDS,
  WAIT_RECORD_FOLDER,
} from "../../src/domain/wait-record.ts";

/** The bounds of every version of the record. A pin, on purpose: bounds that move without a new version go red. */
const FROZEN: Record<number, number[]> = {
  1: [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 60000, 120000],
};

const isAct = (name: string): name is ActName => Object.hasOwn(ACT_WAITS, name);
const RECORDED = Object.keys(ACT_WAITS)
  .filter(isAct)
  .filter((name) => isRecorded(ACT_WAITS[name]));

const line = (over: Partial<HistogramLine> = {}): HistogramLine => ({
  act: "runPoll",
  day: 20809,
  budget: 10_000,
  served: { 1: 150, 2: 30, 5: 4, 10: 1 },
  gaveUp: 0,
  ...over,
});

/** Exactly the five keys, checked by the compiler: a key added to the line does not compile. */
type Five = "act" | "day" | "budget" | "served" | "gaveUp";
type Exactly = [keyof HistogramLine, Five] extends [Five, keyof HistogramLine] ? true : false;

/** What the file may hold, and nothing else. */
const PRIVATE =
  /^\{"act":"[A-Za-z]+","day":\d+,"budget":\d+,"served":\{(?:"(?:\d+|over)":\d+(?:,(?!\}))?)*\},"gaveUp":\d+\}\n$/;

describe("the buckets", () => {
  test("a wait lands in the first bound that holds it, rounded first", () => {
    expect(bucketOf(0)).toBe(1);
    expect(bucketOf(12.6)).toBe(20);
    expect(bucketOf(10.4)).toBe(10);
    expect(bucketOf(10.6)).toBe(20);
    expect(bucketOf(10)).toBe(10);
    expect(bucketOf(11)).toBe(20);
    expect(bucketOf(LARGEST_BOUND)).toBe(LARGEST_BOUND);
    expect(bucketOf(LARGEST_BOUND + 1)).toBe(OVER);
  });

  test("the bounds strictly increase and end with the largest", () => {
    WAIT_BOUNDS.slice(1).forEach((bound, at) => {
      expect(bound).toBeGreaterThan(WAIT_BOUNDS[at] ?? Number.NaN);
    });
    expect(WAIT_BOUNDS.at(-1)).toBe(LARGEST_BOUND);
  });

  test("the bounds are frozen for their version, which names the folder", () => {
    expect<readonly number[]>(WAIT_BOUNDS).toEqual(FROZEN[RECORD_VERSION] ?? []);
    expect(WAIT_RECORD_FOLDER).toBe(`waits-${RECORD_VERSION}`);
  });
});

describe("the tally", () => {
  test("counts by act, day and budget, a give-up apart whatever its wait, and is emptied by a drain", () => {
    const tally = new Tally();
    tally.count("runPoll", 1, 10_000, "served", 3);
    tally.count("runPoll", 1, 10_000, "served", 3);
    tally.count("runPoll", 1, 10_000, "gave-up", 3);
    tally.count("runPoll", 1, 500, "served", 3);
    tally.count("runPoll", 2, 10_000, "served", 700);
    tally.count("end", 1, 10_000, "served", 3);
    expect(tally.drain()).toEqual([
      { act: "runPoll", day: 1, budget: 10_000, served: { 5: 2 }, gaveUp: 1 },
      { act: "runPoll", day: 1, budget: 500, served: { 5: 1 }, gaveUp: 0 },
      { act: "runPoll", day: 2, budget: 10_000, served: { 1000: 1 }, gaveUp: 0 },
      { act: "end", day: 1, budget: 10_000, served: { 5: 1 }, gaveUp: 0 },
    ]);
    expect(tally.drain()).toEqual([]);
  });
});

describe("the line", () => {
  test("goes there and back for every recorded act and every bucket, and holds nothing private", () => {
    const served = Object.fromEntries([...WAIT_BOUNDS, OVER].map((bucket, at) => [bucket, at + 1]));
    for (const act of RECORDED) {
      const whole = line({ act, served, gaveUp: 2 });
      const text = encodeLine(whole);
      expect(text).toMatch(PRIVATE);
      expect(decodeLine(text, ACT_WAITS)).toEqual(whole);
    }
  });

  test("the expression takes real lines and refuses a broken one", () => {
    for (const served of [{}, { 1: 1 }, { [OVER]: 2 }]) {
      expect(encodeLine(line({ served }))).toMatch(PRIVATE);
    }
    expect('{"act":"runPoll","day":1,"budget":1,"served":{"1"2"3},"gaveUp":0}\n').not.toMatch(
      PRIVATE,
    );
  });

  test("holds the five keys and no other, and is written from them alone", () => {
    const five: Exactly = true;
    expect(five).toBe(true);
    const wide = { ...line({ served: { 1: 1 } }), command: "secret", stopped: 1 };
    expect(encodeLine(wide)).toBe(
      '{"act":"runPoll","day":20809,"budget":10000,"served":{"1":1},"gaveUp":0}\n',
    );
  });

  test.each([
    ["torn", '{"act":"runPoll","day":2080'],
    ["empty", ""],
    ["foreign", '{"hello":1}'],
    ["not an object", "[1]"],
    ["of an unknown act", encodeLine(line()).replace("runPoll", "nothing")],
    ["of an act that is not recorded", encodeLine(line()).replace("runPoll", "hook")],
    ["with a negative count", '{"act":"end","day":1,"budget":1,"served":{"1":-1},"gaveUp":0}'],
    ["with a key that is no bound", '{"act":"end","day":1,"budget":1,"served":{"3":1},"gaveUp":0}'],
  ])("a line %s is not read", (_, text) => {
    expect(decodeLine(text, ACT_WAITS)).toBeUndefined();
  });

  test("a key it does not know is ignored, so an older reader still reads a newer line", () => {
    const newer = encodeLine(line()).replace('"gaveUp":0', '"gaveUp":0,"stopped":3');
    expect(decodeLine(newer, ACT_WAITS)).toEqual(line());
  });

  test("its file is named by its day and act, and a day is a UTC day number", () => {
    expect(fileOf(line())).toBe("20809.runPoll.jsonl");
    expect(dayOf(DAY - 1)).toBe(0);
    expect(dayOf(DAY)).toBe(1);
  });
});

describe("the window", () => {
  const files = (...days: number[]) => days.map((day) => `${day}.start.jsonl`);

  test("keeps the seven newest days that are there, however far apart", () => {
    expect(expiredFiles(files(1, 10, 20, 30, 40, 50, 60, 70))).toEqual(files(1));
    expect(expiredFiles(files(1, 10, 20, 30, 40, 50, 60))).toEqual([]);
  });

  test("a day counts once, whatever its number of files", () => {
    const two = [...files(1, 2, 3, 4), "4.end.jsonl", ...files(5, 6, 7)];
    expect(expiredFiles(two)).toEqual([]);
  });

  const week = files(94, 95, 96, 97, 98, 99, 100);
  test.each([
    ["a clock 30 days ahead removes one day", 130, files(94)],
    ["a clock 30 days behind removes what it wrote", 70, files(70)],
    ["a clock 8 days behind removes what it wrote", 92, files(92)],
    ["a process suspended since before the week removes what it writes late", 93, files(93)],
  ])("%s", (_, written, expired) => {
    expect(expiredFiles([...week, ...files(written)])).toEqual(expired);
  });

  test("a name that is no day file is never listed", () => {
    expect(expiredFiles(["notes.txt", "5.jsonl", "x.start.jsonl"])).toEqual([]);
    expect(filesAsOf(["notes.txt", ...files(100)], 100, 7).within).toEqual(files(100));
  });

  test("a reader takes the calendar days that end today, and tells those dated after it", () => {
    expect(filesAsOf(files(93, 94, 99, 100, 101), 100, 7)).toEqual({
      within: files(94, 99, 100),
      ahead: files(101),
    });
    expect(filesAsOf(files(95, 99, 100), 100, 2).within).toEqual(files(99, 100));
  });

  test("only the folders of an older version are outdated", () => {
    expect(
      outdatedFolders(["waits-0", "waits-1", "waits-2", "waits-x", "queue", "waits-"]),
    ).toEqual(["waits-0"]);
  });
});

describe("what is read from counts", () => {
  const counts = (served: Counts["served"], gaveUp = 0): Counts => ({ served, gaveUp });

  test("a quantile falls in a bound, above the last one, or in what gave up", () => {
    expect(quantileOf(counts({ 10: 9, 20: 1 }), 90)).toEqual({ kind: "within", bound: 10 });
    expect(quantileOf(counts({ 10: 9, 20: 1 }), 99)).toEqual({ kind: "within", bound: 20 });
    expect(quantileOf(counts({ 10: 1, [OVER]: 9 }), 50)).toEqual({
      kind: "above",
      bound: LARGEST_BOUND,
    });
    expect(quantileOf(counts({ 10: 1 }, 9), 50)).toEqual({ kind: "at-least-budget" });
    expect(quantileOf(counts({}), 50)).toBeUndefined();
  });

  test("the give-ups stay in the denominator: 5 in 100 cannot read as a p99 of 3 s", () => {
    expect(quantileOf(counts({ 5000: 95 }, 5), 99)).toEqual({ kind: "at-least-budget" });
    expect(quantileOf(counts({ 5000: 95 }, 5), 95)).toEqual({ kind: "within", bound: 5000 });
  });

  test("the share above a bound counts what waited longer and what gave up", () => {
    expect(shareAbove(counts({ 10: 6, 20: 2, [OVER]: 1 }, 1), 10)).toBe(0.4);
    expect(countedOf(counts({ 10: 6 }, 1))).toBe(7);
  });

  test("the lines of an act and budget are merged whatever their day", () => {
    expect(
      mergedByBudget([
        line({ served: { 1: 1 }, gaveUp: 1 }),
        line({ day: 2, served: { 1: 2, 5: 1 } }),
        line({ budget: 500, served: { 2: 1 } }),
        line({ act: "end", served: { 1: 1 } }),
      ]),
    ).toEqual([
      { act: "end", budget: 10_000, served: { 1: 1 }, gaveUp: 0 },
      { act: "runPoll", budget: 500, served: { 2: 1 }, gaveUp: 0 },
      { act: "runPoll", budget: 10_000, served: { 1: 3, 5: 1 }, gaveUp: 1 },
    ]);
  });
});

test("the record that keeps nothing takes lines and does nothing", () => {
  expect(NO_RECORD.add([line()])).toBeUndefined();
});
