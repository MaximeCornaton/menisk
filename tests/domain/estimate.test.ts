import { expect, test } from "bun:test";
import { ANY_COMMAND } from "../../src/domain/default-rules.ts";
import { estimate, type Past, type Run, SAID_MARGIN, setAside } from "../../src/domain/estimate.ts";

const passed = (peak: number) => ({ peak, passed: true });
const failed = (peak: number) => ({ peak, passed: false });

const RULE_COST = 4;
const DESCRIBED = { class: "tool", cost: RULE_COST };
const UNKNOWN = { class: ANY_COMMAND.class, cost: RULE_COST };
const own = (...runs: Run[]): Past => ({ own: runs, alike: [] });
const alike = (...runs: Run[]): Past => ({ own: [], alike: runs });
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
  expect(estimate(runs, { ...DESCRIBED, cost: 9 })).toEqual({ cost: 9, from: "default" });
});

test("one run is enough to raise an estimate, even a failed one", () => {
  expect(estimate(own(failed(6)), DESCRIBED)).toEqual({ cost: 6, from: "measured" });
  const runs = own(passed(1), passed(1), passed(1), failed(7));
  expect(estimate(runs, DESCRIBED).cost).toBe(7);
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
  const past = { own: [failed(3)], alike: LIGHT_KIND.alike };
  expect(estimate(past, UNKNOWN)).toEqual({ cost: 3, from: "alike" });
});

test("its own runs beat its kind once they are trusted", () => {
  const past = { own: [passed(1), passed(1), passed(1)], alike: [passed(6), passed(6), passed(6)] };
  expect(estimate(past, UNKNOWN)).toEqual({ cost: 1, from: "measured" });
});

test("a heavy run of the kind raises the price of every command like it", () => {
  const heavy = alike(passed(0.1), passed(0.1), passed(5));
  expect(estimate(heavy, UNKNOWN)).toEqual({ cost: 5, from: "alike" });
});

const HEAVY = 9;
const THREE_PASSES = own(passed(2), passed(2), passed(2));

test("what the caller says is the figure to start from, in place of the cost of the rule", () => {
  for (const rule of [DESCRIBED, UNKNOWN]) {
    expect(estimate(NOTHING, rule, HEAVY)).toEqual({ cost: HEAVY, from: "default" });
    expect(estimate(NOTHING, rule, 1)).toEqual({ cost: 1, from: "default" });
  }
});

test("a figure said of a new command is not beaten by its kind", () => {
  expect(estimate(LIGHT_KIND, UNKNOWN, HEAVY).cost).toBe(HEAVY);
  expect(estimate(alike(passed(HEAVY), passed(HEAVY), passed(HEAVY)), UNKNOWN, 1).cost).toBe(1);
});

test("one heavier run is enough to raise a figure said, three passes to leave it unused", () => {
  expect(estimate(own(failed(6)), DESCRIBED, 1)).toEqual({ cost: 6, from: "measured" });
  expect(estimate(own(passed(1), passed(1)), DESCRIBED, HEAVY).cost).toBe(HEAVY);
  expect(estimate(THREE_PASSES, DESCRIBED, HEAVY)).toEqual({ cost: 2, from: "measured" });
});

test("a figure said is told as set aside above the margin only, over or under the weight", () => {
  const weight = 4;
  for (const said of [weight - SAID_MARGIN, weight, weight + SAID_MARGIN]) {
    expect(setAside(said, weight)).toBe(false);
  }
  const past = 0.01;
  expect(setAside(weight - SAID_MARGIN - past, weight)).toBe(true);
  expect(setAside(weight + SAID_MARGIN + past, weight)).toBe(true);
  expect(setAside(undefined, weight)).toBe(false);
});
