import { expect, test } from "bun:test";
import { judge, MEASURES, roundsNeeded } from "./claims.ts";
import { BALANCED, NOTHING } from "./names.ts";
import type { Outcome } from "./result.ts";

const outcome = (contender: string, round: number, total: number, unfinished = 0): Outcome => ({
  contender,
  os: "darwin",
  case: "test",
  round,
  total,
  smallMedian: 1,
  smallWorst: 1,
  largeMedian: 1,
  firstGib: 1,
  peakGib: 1,
  swappedInGib: 0,
  swappedOutGib: 0,
  warningShare: 0,
  criticalShare: 0,
  oomKills: null,
  lost: 0,
  killed: 0,
  unfinished,
  commands: [],
});

const [allDone] = MEASURES;
if (!allDone) throw new Error("no measure");
const rounds = (count: number, mine: number, other: number, undone = 0) =>
  Array.from({ length: count }, (_, n) => [
    outcome(BALANCED, n + 1, mine),
    outcome(NOTHING, n + 1, other, undone),
  ]).flat();

test("the rounds needed are those of a one-sided sign test at 5 %", () => {
  expect([6, 7, 8, 9, 10, 11, 12].map(roundsNeeded)).toEqual([6, 7, 7, 8, 9, 9, 10]);
});

test("a difference is judged only on 6 rounds, and only above its margin", () => {
  expect(judge(allDone, NOTHING, rounds(5, 500, 900)).verdict).toBe(
    "not judged, fewer than 6 rounds",
  );
  expect(judge(allDone, NOTHING, rounds(6, 500, 900)).verdict).toBe("better");
  expect(judge(allDone, NOTHING, rounds(6, 900, 500)).verdict).toBe("worse");
  expect(judge(allDone, NOTHING, rounds(6, 690, 700)).same).toBe(6);
});

test("a run that left work undone ends after any that did it all", () => {
  expect(judge(allDone, NOTHING, rounds(6, 1100, 900, 1)).verdict).toBe("better");
});
