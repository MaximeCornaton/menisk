import { expect, test } from "bun:test";
import { estimate } from "../../src/domain/estimate.ts";

const passed = (peak: number) => ({ peak, passed: true });
const failed = (peak: number) => ({ peak, passed: false });

test("a command never measured costs what its rule says", () => {
  expect(estimate([], 4, null)).toEqual({ cost: 4, from: "default" });
});

test("after three passes, the highest peak, above or below the rule", () => {
  expect(estimate([passed(1.5), passed(2.5), passed(2)], 4, null)).toEqual({
    cost: 2.5,
    from: "measured",
  });
  expect(estimate([passed(1), passed(6), passed(1)], 4, null).cost).toBe(6);
});

test("runs that failed early do not make a command look small", () => {
  expect(estimate([failed(0.1), failed(0.1), failed(0.1), passed(0.2)], 9, null)).toEqual({
    cost: 9,
    from: "default",
  });
});

test("one run is enough to raise an estimate, even a failed one", () => {
  expect(estimate([failed(6)], 4, null)).toEqual({ cost: 6, from: "measured" });
  expect(estimate([passed(1), passed(1), passed(1), failed(7)], 4, null).cost).toBe(7);
});

test("what the caller says wins", () => {
  expect(estimate([passed(6)], 4, 2)).toEqual({ cost: 2, from: "given" });
});
