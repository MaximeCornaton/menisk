import { describe, expect, test } from "bun:test";
import { estimate, type Past, type Run } from "../../src/domain/estimate.ts";

const passed = (peak: number) => ({ peak, showsNeed: true });
const failed = (peak: number) => ({ peak, showsNeed: false });

const DESCRIBED = { fallback: 4, given: null, unknown: false, ofWrapper: false };
const UNKNOWN = { ...DESCRIBED, unknown: true };
/** A rule that names the wrapper itself, as `^env -i npx tsc`. */
const OF_WRAPPER = { ...DESCRIBED, fallback: 9, ofWrapper: true };
const own = (...runs: Run[]): Past => ({ own: runs, behind: [], alike: [], kindDecides: false });
const alike = (...runs: Run[]): Past => ({ own: [], behind: [], alike: runs, kindDecides: false });
const NOTHING = own();

test("a command never measured costs what its rule says", () => {
  expect(estimate(NOTHING, DESCRIBED)).toEqual({ cost: 4, from: "default" });
});

test("after three passes, the highest peak, above or below the rule", () => {
  expect(estimate(own(passed(1.5), passed(2.5), passed(2)), DESCRIBED)).toEqual({
    cost: 2.5,
    from: "measured",
  });
  expect(estimate(own(passed(1), passed(6), passed(1)), DESCRIBED).cost).toBe(6);
});

test("runs that failed early do not make a command look small", () => {
  const runs = own(failed(0.1), failed(0.1), failed(0.1), passed(0.2));
  expect(estimate(runs, { ...DESCRIBED, fallback: 9 })).toEqual({ cost: 9, from: "default" });
});

test("one run is enough to raise an estimate, even a failed one", () => {
  expect(estimate(own(failed(6)), DESCRIBED)).toEqual({ cost: 6, from: "measured" });
  const runs = own(passed(1), passed(1), passed(1), failed(7));
  expect(estimate(runs, DESCRIBED).cost).toBe(7);
});

test("what the caller says wins", () => {
  expect(estimate(own(passed(6)), { ...DESCRIBED, given: 2 })).toEqual({ cost: 2, from: "given" });
  expect(estimate(alike(passed(6)), { ...UNKNOWN, given: 2 })).toEqual({ cost: 2, from: "given" });
});

const LIGHT_KIND = alike(passed(0.1), passed(0.2), passed(0.1));

test("a command no rule describes learns from commands like it, after three passes", () => {
  expect(estimate(LIGHT_KIND, UNKNOWN)).toEqual({ cost: 0.2, from: "alike" });
  expect(estimate(alike(passed(0.1), passed(0.2), failed(0.1)), UNKNOWN)).toEqual({
    cost: 4,
    from: "default",
  });
});

test("a command a rule describes never learns from its kind: its rule is the price of the kind", () => {
  expect(estimate(LIGHT_KIND, DESCRIBED)).toEqual({ cost: 4, from: "default" });
});

test("a kind never prices a command below the highest of its own runs", () => {
  const past = { own: [failed(3)], behind: [], alike: LIGHT_KIND.alike, kindDecides: false };
  expect(estimate(past, UNKNOWN)).toEqual({ cost: 3, from: "measured" });
});

test("its own runs beat its kind once they are trusted", () => {
  const past = {
    own: [passed(1), passed(1), passed(1)],
    behind: [],
    alike: [passed(6), passed(6), passed(6)],
    kindDecides: false,
  };
  expect(estimate(past, UNKNOWN)).toEqual({ cost: 1, from: "measured" });
});

test("a heavy run of the kind raises the price of every command like it", () => {
  const heavy = alike(passed(0.1), passed(0.1), passed(5));
  expect(estimate(heavy, UNKNOWN)).toEqual({ cost: 5, from: "alike" });
});

describe("the runs of the plain command behind the wrappers", () => {
  const behind = (own: Run[], runs: Run[], alikeRuns: Run[] = []): Past => ({
    own,
    behind: runs,
    alike: alikeRuns,
    kindDecides: false,
  });
  const small = [passed(0.4), passed(0.4), passed(0.4)];

  test("once trusted, stand for a line that has too few of its own, never below them", () => {
    expect(estimate(behind([], small), DESCRIBED)).toEqual({ cost: 0.4, from: "alike" });
    expect(estimate(behind([failed(1)], small), DESCRIBED)).toEqual({
      cost: 1,
      from: "measured",
    });
  });

  test("come before the kind, and give way to the trusted runs of the line", () => {
    const heavy = [passed(6), passed(6), passed(6)];
    expect(estimate(behind([], small, heavy), UNKNOWN)).toEqual({
      cost: 0.4,
      from: "alike",
    });
    expect(estimate(behind(heavy, small), DESCRIBED)).toEqual({
      cost: 6,
      from: "measured",
    });
  });

  test("until trusted, only raise what the rule says", () => {
    expect(estimate(behind([], [passed(0.4)]), DESCRIBED)).toEqual({
      cost: 4,
      from: "default",
    });
    expect(estimate(behind([], [failed(5)]), DESCRIBED)).toEqual({
      cost: 5,
      from: "alike",
    });
  });

  test("never lower a rule that speaks of the wrapper: they only raise it", () => {
    expect(estimate(behind([], small), OF_WRAPPER)).toEqual({ cost: 9, from: "default" });
    const heavy = [passed(10), passed(10), passed(10)];
    expect(estimate(behind([], heavy), OF_WRAPPER)).toEqual({ cost: 10, from: "alike" });
  });

  test("a figure is said to be of the line only when a run of its own has it", () => {
    expect(estimate(behind([passed(0.2)], small), DESCRIBED)).toEqual({ cost: 0.4, from: "alike" });
    expect(estimate(behind([failed(5)], [passed(0.4)]), DESCRIBED).from).toBe("measured");
    expect(
      estimate(behind([passed(5), passed(1)], [passed(5), passed(5), passed(5)]), DESCRIBED),
    ).toEqual({
      cost: 5,
      from: "measured",
    });
  });
});
