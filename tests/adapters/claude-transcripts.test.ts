import { describe, expect, test } from "bun:test";
import { recordOf } from "../../src/adapters/claude-transcripts.ts";

/** A line of a transcript, with the usage as it is written (JSON text, so that 1e999 can be said). */
const line = (usage: string) =>
  `{"type":"assistant","timestamp":"2026-12-01T10:00:00Z","message":{"id":"m","model":"a-model","usage":${usage}}}`;

const tokensOf = (usage: string) => {
  const record = recordOf(line(usage));
  if (!record || !("call" in record)) throw new Error("no call");
  return record.call.tokens;
};

test("a consistent line is read as it says", () => {
  expect(
    tokensOf(
      `{"input_tokens":1,"cache_read_input_tokens":2,"cache_creation_input_tokens":7,"cache_creation":{"ephemeral_5m_input_tokens":3,"ephemeral_1h_input_tokens":4},"output_tokens":5}`,
    ),
  ).toEqual({ input: 1, cacheRead: 2, cacheWrite5m: 3, cacheWrite1h: 4, output: 5 });
});

describe("whatever a line says, no count of the call is negative or infinite", () => {
  test.each([
    [
      "a 1-hour write above the total",
      `{"cache_creation_input_tokens":3,"cache_creation":{"ephemeral_1h_input_tokens":9}}`,
    ],
    ["a negative total", `{"cache_creation_input_tokens":-5}`],
    [
      "a negative 1-hour write",
      `{"cache_creation_input_tokens":2,"cache_creation":{"ephemeral_1h_input_tokens":-9}}`,
    ],
    [
      "a negative input and output",
      `{"input_tokens":-1,"output_tokens":-2,"cache_read_input_tokens":-3}`,
    ],
    [
      "an infinite count",
      `{"input_tokens":1e999,"cache_creation_input_tokens":1e999,"output_tokens":-1e999}`,
    ],
    [
      "counts that are not numbers",
      `{"input_tokens":"3","cache_creation_input_tokens":null,"output_tokens":[]}`,
    ],
    ["no count at all", `{}`],
  ])("%s", (_, usage) => {
    for (const count of Object.values(tokensOf(usage))) {
      expect(Number.isFinite(count)).toBe(true);
      expect(count).toBeGreaterThanOrEqual(0);
    }
  });

  test("a 1-hour write above the total leaves no 5-minute write", () => {
    const tokens = tokensOf(
      `{"cache_creation_input_tokens":3,"cache_creation":{"ephemeral_1h_input_tokens":9}}`,
    );
    expect([tokens.cacheWrite5m, tokens.cacheWrite1h]).toEqual([0, 9]);
  });
});
