import { describe, expect, test } from "bun:test";
import { costOf } from "../../src/domain/prices.ts";
import { call } from "./calls.ts";

const MILLION = 1_000_000;

describe("costOf", () => {
  test("prices each kind of token at the published rate", () => {
    const tokens = {
      input: MILLION,
      cacheRead: MILLION,
      cacheWrite5m: MILLION,
      cacheWrite1h: MILLION,
      output: MILLION,
    };
    const cost = costOf(call({ tokens }));
    expect(cost?.input).toBeCloseTo(4);
    expect(cost?.cacheRead).toBeCloseTo(0.2);
    expect(cost?.cacheWrite).toBeCloseTo(5 + 8);
    expect(cost?.output).toBeCloseTo(20);
  });

  test.each([
    { model: "claude-opus-5-6", input: 4, cacheRead: 0.2, output: 20 },
    { model: "claude-sonnet-5-6", input: 2, cacheRead: 0.1, output: 10 },
  ])("$model has its published price", ({ model, ...published }) => {
    const tokens = { input: MILLION, cacheRead: MILLION, output: MILLION };
    const cost = costOf(call({ model, tokens }));
    expect(cost?.input).toBeCloseTo(published.input);
    expect(cost?.cacheRead).toBeCloseTo(published.cacheRead);
    expect(cost?.output).toBeCloseTo(published.output);
  });

  test("fast mode doubles the price", () => {
    expect(costOf(call({ fast: true, tokens: { output: MILLION } }))?.output).toBeCloseTo(40);
  });

  test("Haiku 5.5 costs more once the whole prompt passes 100,000 tokens", () => {
    const model = "claude-haiku-5-5";
    const short = costOf(call({ model, tokens: { cacheRead: 100_000, output: MILLION } }));
    const long = costOf(call({ model, tokens: { input: 1, cacheRead: 100_000, output: MILLION } }));
    expect(short?.output).toBeCloseTo(0.5);
    expect(long?.output).toBeCloseTo(2.5);
  });

  test("a dated model id has the price of its model", () => {
    const cost = costOf(call({ model: "claude-haiku-4-5-20251001", tokens: { input: MILLION } }));
    expect(cost?.input).toBeCloseTo(1);
  });

  test("an unknown model has no price, rather than a free one", () => {
    expect(costOf(call({ model: "claude-next", tokens: { input: 1 } }))).toBeUndefined();
  });
});
