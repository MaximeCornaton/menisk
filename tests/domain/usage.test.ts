import { describe, expect, test } from "bun:test";
import { totalCost } from "../../src/domain/prices.ts";
import { MINUTE } from "../../src/domain/units.ts";
import { usageBy } from "../../src/domain/usage.ts";
import { call } from "./calls.ts";

describe("usageBy", () => {
  test("groups calls, the most expensive group first", () => {
    const calls = [
      call({ id: "1", conversation: "small", tokens: { output: 10 } }),
      call({ id: "2", conversation: "big", tokens: { cacheRead: 100, output: 1000 } }),
      call({ id: "3", conversation: "big", at: 1, tokens: { cacheRead: 300, output: 1000 } }),
    ];
    const groups = usageBy(calls, 0, (one) => one.conversation);
    expect(groups.map((group) => group.key)).toEqual(["big", "small"]);
    expect(groups[0]?.usage).toMatchObject({ calls: 2, context: 200 });
  });

  test("a call before the window is not counted, but tells that the cache had expired", () => {
    const calls = [
      call({ id: "before", at: 0, tokens: { cacheWrite5m: 1000 } }),
      call({ id: "inside", at: 10 * MINUTE, tokens: { cacheWrite5m: 1000 } }),
    ];
    const usage = usageBy(calls, 5 * MINUTE, () => "all")[0]?.usage;
    expect(usage?.calls).toBe(1);
    expect(usage?.rebuilt.expired).toBeGreaterThan(0);
  });

  test("conversations mixed in time are judged one by one", () => {
    const calls = [
      call({ id: "a1", conversation: "a", at: 0, tokens: { cacheWrite5m: 1000 } }),
      call({ id: "b1", conversation: "b", at: 1, tokens: { cacheWrite5m: 1000 } }),
      call({ id: "a2", conversation: "a", at: 2, tokens: { cacheRead: 1000 } }),
    ];
    expect(usageBy(calls, 0, () => "all")[0]?.usage.rebuilt).toEqual({ expired: 0, changed: 0 });
  });

  test("a call without a known price is counted apart", () => {
    const twice = [
      call({ model: "unknown", tokens: { output: 5 } }),
      call({ id: "2", model: "unknown" }),
    ];
    const usage = usageBy(twice, 0, () => "all")[0]?.usage;
    expect(usage?.unpriced).toBe(2);
    expect(usage?.unpricedModels).toEqual(["unknown"]);
    expect(usage && totalCost(usage.cost)).toBe(0);
  });

  test("an estimated call says by which model, and marks what it paid again", () => {
    const model = "claude-opus-999";
    const calls = [
      call({ id: "1", model, at: 0, tokens: { cacheWrite5m: 1000 } }),
      call({ id: "2", model, at: 10 * MINUTE, tokens: { cacheWrite5m: 1000 } }),
    ];
    const usage = usageBy(calls, 0, () => "all")[0]?.usage;
    expect(Object.keys(usage?.pricedAs ?? {})).toEqual([model]);
    expect(usage?.pricedAs[model]).toStartWith("claude-opus-");
    expect(usage?.rebuiltEstimated).toEqual({ expired: true, changed: false });
    expect(usage?.unpriced).toBe(0);
  });

  test("a call at a price of its own marks nothing", () => {
    const usage = usageBy([call({ tokens: { output: 5 } })], 0, () => "all")[0]?.usage;
    expect(usage?.pricedAs).toEqual({});
  });
});
