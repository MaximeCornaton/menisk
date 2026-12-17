import { describe, expect, test } from "bun:test";
import { estimate } from "../../src/domain/estimate.ts";

/** What one small job may need on the machine of the test. */
const SMALL = 1.5;
const passed = (peak: number) => ({ peak, passed: true });
const failed = (peak: number) => ({ peak, passed: false });

test("a command never measured costs what its rule says", () => {
  expect(estimate([], 4, null, SMALL)).toEqual({ cost: 4, from: "default" });
});

test("after three passes, the highest peak, above or below the rule", () => {
  expect(estimate([passed(1.5), passed(2.5), passed(2)], 4, null, SMALL)).toEqual({
    cost: 2.5,
    from: "measured",
  });
  expect(estimate([passed(1), passed(6), passed(1)], 4, null, SMALL).cost).toBe(6);
});

test("runs that failed early do not make a command look small", () => {
  expect(estimate([failed(0.1), failed(0.1), failed(0.1), failed(0.2)], 9, null, SMALL)).toEqual({
    cost: 9,
    from: "default",
  });
});

test("one run is enough to raise an estimate, even a failed one", () => {
  expect(estimate([failed(6)], 4, null, SMALL)).toEqual({ cost: 6, from: "measured" });
  expect(estimate([passed(1), passed(1), passed(1), failed(7)], 4, null, SMALL).cost).toBe(7);
});

test("what the caller says wins", () => {
  expect(estimate([passed(6)], 4, 2, SMALL)).toEqual({ cost: 2, from: "given" });
});

describe("a command that passed once and needs little", () => {
  test("costs its peak: one pass is enough when a small job could have had it", () => {
    expect(estimate([passed(0.2)], 4, null, SMALL)).toEqual({ cost: 0.2, from: "measured" });
    expect(estimate([passed(SMALL)], 4, null, SMALL).cost).toBe(SMALL);
    expect(estimate([passed(1.6)], 4, null, SMALL)).toEqual({ cost: 4, from: "default" });
  });

  test("a heavier failed run still raises it", () => {
    expect(estimate([passed(0.2), failed(3)], 4, null, SMALL).cost).toBe(3);
    expect(estimate([passed(0.2), failed(6)], 4, null, SMALL).cost).toBe(6);
  });

  test("one heavy pass among light ones keeps the rule until three passes", () => {
    expect(estimate([passed(0.2), passed(2)], 4, null, SMALL).from).toBe("default");
  });
});
