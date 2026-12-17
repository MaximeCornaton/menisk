import type { Call, Tokens } from "../../src/domain/call.ts";

const NO_TOKENS: Tokens = { input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0 };

/** A call for a test: only what the test is about is written in it. */
export function call(
  given: Partial<Omit<Call, "tokens">> & { tokens?: Partial<Tokens> } = {},
): Call {
  const { tokens, ...rest } = given;
  return {
    id: "call",
    conversation: "agent",
    model: "claude-opus-5-5",
    fast: false,
    at: 0,
    ...rest,
    tokens: { ...NO_TOKENS, ...tokens },
  };
}

export const MINUTE = 60_000;
