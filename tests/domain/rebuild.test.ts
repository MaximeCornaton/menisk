import { describe, expect, test } from "bun:test";
import type { Call } from "../../src/domain/call.ts";
import table from "../../src/domain/prices.json";
import { rebuildsOf } from "../../src/domain/rebuild.ts";
import { MINUTE } from "../../src/domain/units.ts";
import { call } from "./calls.ts";

const first = call({ id: "first", tokens: { cacheWrite5m: 100_000 } });

describe("rebuildsOf", () => {
  test("reading the cache and writing only what is new is not a rebuild", () => {
    const next = call({
      id: "next",
      at: MINUTE,
      tokens: { cacheRead: 100_000, cacheWrite5m: 500 },
    });
    expect(rebuildsOf([first, next]).size).toBe(0);
  });

  test("a subagent idle for more than 5 minutes pays its context again", () => {
    const late = call({ id: "late", at: 6 * MINUTE, tokens: { cacheWrite5m: 100_500 } });
    const rebuild = rebuildsOf([first, late]).get("late");
    expect(rebuild).toMatchObject({ cause: "expired", tokens: 100_000, idleMs: 6 * MINUTE });
    // The 100k tokens at the price of a write instead of the price of a read.
    const { input, cacheRead } = table.models["claude-opus-5-5"];
    const above = input * table.factors.cacheWrite5m - cacheRead;
    expect(rebuild?.cost).toBeCloseTo((100_000 * above) / 1_000_000);
  });

  test("a one hour cache survives a ten minute wait and not a longer one than an hour", () => {
    const session = call({ id: "session", tokens: { cacheWrite1h: 100_000 } });
    const after = (minutes: number) =>
      rebuildsOf([
        session,
        call({ id: "next", at: minutes * MINUTE, tokens: { cacheWrite1h: 100_000 } }),
      ]).get("next")?.cause;
    expect(after(10)).toBe("changed");
    expect(after(61)).toBe("expired");
  });

  test.each<[string, Partial<Call>]>([
    ["another model", { model: "claude-sonnet-5-5" }],
    ["fast mode", { fast: true }],
  ])("%s has a cache of its own: a pause before it is not the cause", (_, other) => {
    const late = (over: Partial<Call>) =>
      call({ id: "late", at: 6 * MINUTE, ...over, tokens: { cacheWrite5m: 100_000 } });
    const causeAfter = (before: Call, after: Call) =>
      rebuildsOf([before, after]).get("late")?.cause;
    const otherFirst = call({ id: "first", ...other, tokens: { cacheWrite5m: 100_000 } });
    expect(causeAfter(first, late(other))).toBe("changed");
    expect(causeAfter(otherFirst, late({}))).toBe("changed");
    expect(causeAfter(otherFirst, late(other))).toBe("expired");
  });

  test("a call that writes nothing keeps the life of the cache it refreshed", () => {
    const calls = [
      call({ id: "a", tokens: { cacheWrite1h: 1000 } }),
      call({ id: "b", at: MINUTE, tokens: { cacheRead: 1000 } }),
      call({ id: "c", at: 31 * MINUTE, tokens: { cacheWrite1h: 1000 } }),
    ];
    expect(rebuildsOf(calls).get("c")?.cause).toBe("changed");
  });

  test("only the part that was already cached counts", () => {
    const partial = call({
      id: "partial",
      at: 6 * MINUTE,
      tokens: { cacheRead: 30_000, cacheWrite5m: 90_000 },
    });
    expect(rebuildsOf([first, partial]).get("partial")?.tokens).toBe(70_000);
  });

  test("a compacted conversation writes new content, not a rebuild", () => {
    const compacted = call({ id: "compacted", at: 9 * MINUTE, tokens: { cacheWrite5m: 20_000 } });
    expect(rebuildsOf([first, compacted]).size).toBe(0);
  });
});
