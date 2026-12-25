import { describe, expect, test } from "bun:test";
import { type Priced, type PriceTable, pricing, totalCost } from "../../src/domain/prices.ts";
import { call } from "./calls.ts";

const MILLION = 1_000_000;

/** A price whose three figures tell which model it is the price of. */
const priceOfInput = (input: number) => ({ input, output: input * 5, cacheRead: input / 10 });

/** Prices of no published page: the rules are read on them, so a price that changes changes no test. */
const TABLE: PriceTable = {
  page: "",
  readOn: "",
  factors: { cacheWrite5m: 3, cacheWrite1h: 7, fast: 11 },
  models: {
    "claude-opus-10": priceOfInput(30),
    "claude-opus-9-2": priceOfInput(20),
    "claude-opus-9": priceOfInput(10),
    "claude-sonnet-2-10": priceOfInput(3),
    "claude-sonnet-2-9": priceOfInput(2),
    "claude-haiku-1": {
      ...priceOfInput(1),
      longPrompt: { over: 100, ...priceOfInput(4) },
    },
  },
};

const price = pricing(TABLE);
const costOf = (priced: Priced) => (priced.is === "unknown" ? undefined : priced.cost);
/** The dollars of a million input tokens: the input price the rule took. */
const inputPrice = (model: string) =>
  costOf(price(call({ model, tokens: { input: MILLION } })))?.input;

describe("pricing", () => {
  test("prices each kind of token, the cache writes by their factors", () => {
    const tokens = {
      input: MILLION,
      cacheRead: MILLION,
      cacheWrite5m: MILLION,
      cacheWrite1h: MILLION,
      output: MILLION,
    };
    const priced = price(call({ model: "claude-opus-9", tokens }));
    expect(priced.is).toBe("known");
    expect(costOf(priced)?.input).toBeCloseTo(10);
    expect(costOf(priced)?.cacheRead).toBeCloseTo(1);
    expect(costOf(priced)?.cacheWrite).toBeCloseTo(30 + 70);
    expect(costOf(priced)?.output).toBeCloseTo(50);
  });

  test("fast mode multiplies every price by its factor", () => {
    const tokens = { cacheRead: MILLION, output: MILLION };
    const cost = costOf(price(call({ model: "claude-opus-9", fast: true, tokens })));
    expect(cost && totalCost(cost)).toBeCloseTo(11 * (1 + 50));
  });

  test("a model with two prices takes the long one once the whole prompt passes its length", () => {
    const at = (input: number) =>
      costOf(
        price(
          call({ model: "claude-haiku-1", tokens: { input, cacheRead: 100, output: MILLION } }),
        ),
      )?.output;
    expect(at(0)).toBeCloseTo(5);
    expect(at(1)).toBeCloseTo(20);
  });

  test("a dated model id has the price of its model, as its own", () => {
    const priced = price(call({ model: "claude-opus-9-20250101", tokens: { input: MILLION } }));
    expect(priced).toMatchObject({ is: "known", cost: { input: 10 } });
  });

  test.each([
    { model: "claude-opus-11", as: "claude-opus-10" },
    { model: "claude-opus-8-20250101", as: "claude-opus-10" },
    { model: "claude-sonnet-3", as: "claude-sonnet-2-10" },
  ])("$model is estimated at the price of the newest of its family", ({ model, as }) => {
    const priced = price(call({ model, tokens: { input: MILLION } }));
    expect(priced).toMatchObject({ is: "estimated", as });
    expect(inputPrice(model)).toBe(inputPrice(as) ?? Number.NaN);
  });

  test("a model that takes the price of a model with two prices takes both", () => {
    const at = (input: number) =>
      costOf(price(call({ model: "claude-haiku-2", tokens: { input } })))?.input;
    expect(at(100)).toBeCloseTo(100 / MILLION);
    expect(at(101)).toBeCloseTo((101 * 4) / MILLION);
  });

  test.each(["claude-fable-1", "claude-next", "<synthetic>", "constructor"])(
    "%s is of no known family: unknown, rather than free",
    (model) => {
      expect(price(call({ model, tokens: { input: 1 } }))).toEqual({ is: "unknown" });
    },
  );
});
