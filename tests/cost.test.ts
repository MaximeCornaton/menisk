import { expect, test } from "bun:test";
import { costRatio } from "./cost.ts";

/** Turns of one unit of work, far under what a reading must take. */
const TURNS = 10_000;
/** Units long enough for one run of them to take a reading by itself. */
const COLD_UNITS = 1_000;
/** How many times the work of one unit the long act does. */
const MULTIPLE = 16;
/** Half of `MULTIPLE`: under it, a cost this much too high would pass for a fine one. */
const AT_LEAST = MULTIPLE / 2;
/** Twice `MULTIPLE`: the limit the judge is given, which the ratio is under. */
const AT_MOST = 2 * MULTIPLE;

let kept = 0;
/**
 * Work whose result is kept, so that no compiler drops it. A unit is always the same turns: numbers that grew with
 * the work would make a turn of a long act cost more than one of a short one.
 */
const units = (count: number) => () => {
  for (let unit = 0; unit < count; unit++) {
    for (let turn = 0; turn < TURNS; turn++) kept = (kept + turn * turn) % 1_000_003;
  }
};

const short = units(1);
const long = units(MULTIPLE);

test("tells how many times the work of an act is that of another", () => {
  const ratio = costRatio(short, long, AT_MOST);
  expect(ratio).toBeGreaterThan(AT_LEAST);
  expect(ratio).toBeLessThan(AT_MOST);
});

test("tells it too of a reference that was slow the first time, as code that is not warm yet", () => {
  let runs = 0;
  const first = units(COLD_UNITS);
  const cold = () => (runs++ === 0 ? first() : short());
  expect(costRatio(cold, long, AT_MOST)).toBeGreaterThan(AT_LEAST);
});
