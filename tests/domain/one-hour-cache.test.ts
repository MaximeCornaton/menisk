import { describe, expect, test } from "bun:test";
import type { Call } from "../../src/domain/call.ts";
import { oneHourCache } from "../../src/domain/one-hour-cache.ts";
import table from "../../src/domain/prices.json";
import { DAY, HOUR, MINUTE } from "../../src/domain/units.ts";
import { call } from "./calls.ts";

const SINCE = 30 * DAY;
const WEEK = { since: SINCE, until: SINCE + 7 * DAY };
const TOKENS = 100_000;

/** What `TOKENS` cost, in dollars, as each is billed for the model of the tests. */
const { input, cacheRead } = table.models["claude-opus-5-5"];
const { cacheWrite5m, cacheWrite1h, fast } = table.factors;
const dollars = (perMillion: number) => (TOKENS * perMillion) / 1_000_000;
const READ = dollars(cacheRead);
const FIVE_MINUTES = dollars(input * cacheWrite5m);
const ONE_HOUR = dollars(input * cacheWrite1h);
/** What an hour of life costs more, for each write. */
const PREMIUM = ONE_HOUR - FIVE_MINUTES;

let made = 0;
/** A call that writes `TOKENS` for 5 minutes, unless told, some time after the start of the window. */
const write = (after: number, over: Parameters<typeof call>[0] = {}): Call =>
  call({ id: `call ${made++}`, at: SINCE + after, tokens: { cacheWrite5m: TOKENS }, ...over });

/** Conversations that each pause once for 6 minutes: a cache of one hour saves `PAUSED` on each. */
const paused = (count: number): Call[] =>
  Array.from({ length: count }, (_, at) => `paused ${at}`).flatMap((conversation) => [
    write(0, { conversation }),
    write(6 * MINUTE, { conversation }),
  ]);
const PAUSED = 2 * FIVE_MINUTES - ONE_HOUR - READ;

const ofOneType = (calls: readonly Call[], window = WEEK) =>
  oneHourCache(calls, window, () => "builder");

/** Enough of them to be told whatever a case below adds or takes. */
const MANY = 100;
/** What a case saves, below zero when it costs more: told apart from the many conversations it is judged with. */
const savedBy = (calls: readonly Call[]): number => {
  const [found] = ofOneType([...paused(MANY), ...calls]) ?? [];
  if (!found) throw new Error("the many pauses gave no advice");
  return found.saving - MANY * PAUSED;
};

describe("oneHourCache", () => {
  test("a pause of 6 minutes saves a write, less what an hour costs more", () => {
    expect(ofOneType(paused(MANY))).toEqual([
      {
        type: "builder",
        paid: expect.closeTo(MANY * 2 * FIVE_MINUTES),
        saving: expect.closeTo(MANY * PAUSED),
        estimated: false,
      },
    ]);
  });

  const other = { model: "claude-sonnet-5-5" };
  const otherInput = table.models["claude-sonnet-5-5"].input;
  const OTHER_PREMIUM = dollars(otherInput * (cacheWrite1h - cacheWrite5m));
  test.each<[string, Call[], number]>([
    [
      "two pauses in a row",
      [write(0), write(10 * MINUTE), write(30 * MINUTE)],
      3 * FIVE_MINUTES - ONE_HOUR - 2 * READ,
    ],
    [
      "a pause as long as the cache lives",
      [write(0), write(HOUR)],
      2 * FIVE_MINUTES - ONE_HOUR - READ,
    ],
    ["a pause of 61 minutes", [write(0), write(61 * MINUTE)], -2 * PREMIUM],
    [
      "no pause",
      [write(0), write(2 * MINUTE, { tokens: { cacheRead: TOKENS, cacheWrite5m: TOKENS } })],
      -2 * PREMIUM,
    ],
    ["a context changed without a pause", [write(0), write(MINUTE)], -2 * PREMIUM],
    [
      "another model during a pause",
      [write(0, other), write(10 * MINUTE)],
      -OTHER_PREMIUM - PREMIUM,
    ],
    [
      "fast mode turned on during a pause",
      [write(0), write(10 * MINUTE, { fast: true })],
      -PREMIUM - fast * PREMIUM,
    ],
    [
      "a call before the window, which tells of the pause",
      [write(-MINUTE), write(9 * MINUTE)],
      FIVE_MINUTES - READ,
    ],
    [
      "a context that grew during a pause: what it adds is written, not read",
      [write(0), write(6 * MINUTE, { tokens: { cacheWrite5m: 2 * TOKENS } })],
      3 * FIVE_MINUTES - 2 * ONE_HOUR - READ,
    ],
    [
      "an hour already written before the setting was taken away",
      [write(0, { tokens: { cacheWrite1h: TOKENS } }), write(10 * MINUTE)],
      -PREMIUM,
    ],
    [
      "a call that writes both kinds: only what it wrote for 5 minutes can be saved",
      [
        write(0),
        write(6 * MINUTE, { tokens: { cacheWrite5m: TOKENS / 2, cacheWrite1h: TOKENS / 2 } }),
        write(DAY),
      ],
      1.5 * FIVE_MINUTES - ONE_HOUR - READ / 2 - PREMIUM,
    ],
    ["a model without a price", [write(0, { model: "unknown" })], 0],
    ["a call that writes no cache", [write(0, { tokens: { cacheRead: TOKENS } })], 0],
  ])("%s", (_, calls, saving) => {
    expect(savedBy(calls)).toBeCloseTo(saving);
  });

  test("a type whose last cache is one of an hour has the setting already", () => {
    const set = write(DAY, { conversation: "set", tokens: { cacheWrite1h: TOKENS } });
    expect(ofOneType([set, ...paused(MANY)])).toEqual([]);
    const readAfter = write(2 * DAY, { conversation: "set", tokens: { cacheRead: TOKENS } });
    expect(ofOneType([set, ...paused(MANY), readAfter])).toEqual([]);
    const lostAfter = write(2 * DAY, { conversation: "lost" });
    expect(ofOneType([set, ...paused(MANY), lostAfter])).toHaveLength(1);
  });

  test("a window shorter than seven days is not judged", () => {
    const calls = paused(MANY);
    expect(ofOneType(calls, { ...WEEK, until: WEEK.until - 1 })).toBeUndefined();
    expect(ofOneType([], WEEK)).toEqual([]);
  });

  test("a saving under a dollar is not told", () => {
    const enough = Math.ceil(1 / PAUSED);
    expect(ofOneType(paused(enough))).toHaveLength(1);
    expect(ofOneType(paused(enough - 1))).toEqual([]);
  });

  test("a saving under a tenth of what the type cost is not told", () => {
    const outputPrice = table.models["claude-opus-5-5"].output / 1_000_000;
    const paidFor = (paid: number) => {
      const output = (paid - MANY * 2 * FIVE_MINUTES) / outputPrice;
      return [...paused(MANY), write(0, { conversation: "answer", tokens: { output } })];
    };
    const tenfold = 10 * MANY * PAUSED;
    expect(ofOneType(paidFor(tenfold - 0.01))).toHaveLength(1);
    expect(ofOneType(paidFor(tenfold + 0.01))).toEqual([]);
  });

  test("each type is judged alone, the largest saving first", () => {
    const typed = (type: string, count: number) =>
      paused(count).map((one) => ({ ...one, conversation: `${type}, ${one.conversation}` }));
    const calls = [
      ...typed("small", MANY),
      ...typed("large", 2 * MANY),
      write(0),
      write(-DAY, { conversation: "before" }),
    ];
    const found = oneHourCache(calls, WEEK, ({ conversation }) => conversation.split(",")[0] ?? "");
    expect(found?.map(({ type }) => type)).toEqual(["large", "small"]);
  });

  test("a call at the price of another model marks the amounts", () => {
    const newer = write(0, { conversation: "newer", model: "claude-opus-999" });
    expect(ofOneType([...paused(MANY), newer])?.[0]?.estimated).toBe(true);
  });
});
