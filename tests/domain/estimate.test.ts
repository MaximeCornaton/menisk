import { describe, expect, test } from "bun:test";
import { estimate, type Past, type Run } from "../../src/domain/estimate.ts";

const passed = (peak: number) => ({ peak, passed: true });
const failed = (peak: number) => ({ peak, passed: false });

const DESCRIBED = false;
const UNKNOWN = true;
const own = (...runs: Run[]): Past => ({ own: runs, behind: [], alike: [] });
const alike = (...runs: Run[]): Past => ({ own: [], behind: [], alike: runs });
const NOTHING = own();

test("a command never measured costs what its rule says", () => {
  expect(estimate(NOTHING, 4, null, DESCRIBED)).toEqual({ cost: 4, from: "default" });
});

test("after three passes, the highest peak, above or below the rule", () => {
  expect(estimate(own(passed(1.5), passed(2.5), passed(2)), 4, null, DESCRIBED)).toEqual({
    cost: 2.5,
    from: "measured",
  });
  expect(estimate(own(passed(1), passed(6), passed(1)), 4, null, DESCRIBED).cost).toBe(6);
});

test("runs that failed early do not make a command look small", () => {
  const runs = own(failed(0.1), failed(0.1), failed(0.1), passed(0.2));
  expect(estimate(runs, 9, null, DESCRIBED)).toEqual({ cost: 9, from: "default" });
});

test("one run is enough to raise an estimate, even a failed one", () => {
  expect(estimate(own(failed(6)), 4, null, DESCRIBED)).toEqual({ cost: 6, from: "measured" });
  const runs = own(passed(1), passed(1), passed(1), failed(7));
  expect(estimate(runs, 4, null, DESCRIBED).cost).toBe(7);
});

test("what the caller says wins", () => {
  expect(estimate(own(passed(6)), 4, 2, DESCRIBED)).toEqual({ cost: 2, from: "given" });
  expect(estimate(alike(passed(6)), 4, 2, UNKNOWN)).toEqual({ cost: 2, from: "given" });
});

const LIGHT_KIND = alike(passed(0.1), passed(0.2), passed(0.1));

test("a command no rule describes learns from commands like it, after three passes", () => {
  expect(estimate(LIGHT_KIND, 4, null, UNKNOWN)).toEqual({ cost: 0.2, from: "alike" });
  expect(estimate(alike(passed(0.1), passed(0.2), failed(0.1)), 4, null, UNKNOWN)).toEqual({
    cost: 4,
    from: "default",
  });
});

test("a command a rule describes never learns from its kind: its rule is the price of the kind", () => {
  expect(estimate(LIGHT_KIND, 4, null, DESCRIBED)).toEqual({ cost: 4, from: "default" });
});

test("a kind never prices a command below the highest of its own runs", () => {
  const past = { own: [failed(3)], behind: [], alike: LIGHT_KIND.alike };
  expect(estimate(past, 4, null, UNKNOWN)).toEqual({ cost: 3, from: "alike" });
});

test("its own runs beat its kind once they are trusted", () => {
  const past = {
    own: [passed(1), passed(1), passed(1)],
    behind: [],
    alike: [passed(6), passed(6), passed(6)],
  };
  expect(estimate(past, 4, null, UNKNOWN)).toEqual({ cost: 1, from: "measured" });
});

test("a heavy run of the kind raises the price of every command like it", () => {
  const heavy = alike(passed(0.1), passed(0.1), passed(5));
  expect(estimate(heavy, 4, null, UNKNOWN)).toEqual({ cost: 5, from: "alike" });
});

describe("the runs of the plain command behind the wrappers", () => {
  const behind = (own: Run[], runs: Run[], alikeRuns: Run[] = []): Past => ({
    own,
    behind: runs,
    alike: alikeRuns,
  });
  const small = [passed(0.4), passed(0.4), passed(0.4)];

  test("once trusted, stand for a line that has too few of its own, never below them", () => {
    expect(estimate(behind([], small), 4, null, DESCRIBED)).toEqual({ cost: 0.4, from: "alike" });
    expect(estimate(behind([failed(1)], small), 4, null, DESCRIBED)).toEqual({
      cost: 1,
      from: "alike",
    });
  });

  test("come before the kind, and give way to the trusted runs of the line", () => {
    const heavy = [passed(6), passed(6), passed(6)];
    expect(estimate(behind([], small, heavy), 4, null, UNKNOWN)).toEqual({
      cost: 0.4,
      from: "alike",
    });
    expect(estimate(behind(heavy, small), 4, null, DESCRIBED)).toEqual({
      cost: 6,
      from: "measured",
    });
  });

  test("until trusted, only raise what the rule says", () => {
    expect(estimate(behind([], [passed(0.4)]), 4, null, DESCRIBED)).toEqual({
      cost: 4,
      from: "default",
    });
    expect(estimate(behind([], [failed(5)]), 4, null, DESCRIBED)).toEqual({
      cost: 5,
      from: "measured",
    });
  });
});
