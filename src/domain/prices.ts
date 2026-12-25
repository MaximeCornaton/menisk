import { contextOf, type Tokens } from "./call.ts";

/** Dollars per million tokens, from https://platform.claude.com/docs/en/about-claude/pricing (read 25 Dec 2026). */
interface Rate {
  input: number;
  output: number;
  /** Price of a cache read, as a share of the input price. */
  cacheRead: number;
}

const CACHE_WRITE_5M = 1.25;
const CACHE_WRITE_1H = 2;
const FAST = 2;

const RATES: Record<string, Rate> = {
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.025 },
  "claude-fable-5-1": { input: 10, output: 50, cacheRead: 0.025 },
  "claude-fable-5": { input: 10, output: 50, cacheRead: 0.1 },
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.05 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.05 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.1 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.1 },
  "claude-opus-4-7": { input: 5, output: 25, cacheRead: 0.1 },
  "claude-opus-4-6": { input: 5, output: 25, cacheRead: 0.1 },
  "claude-opus-4-5": { input: 5, output: 25, cacheRead: 0.1 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.05 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.05 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-4-6": { input: 3, output: 15, cacheRead: 0.1 },
  "claude-sonnet-4-5": { input: 3, output: 15, cacheRead: 0.1 },
  "claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1 },
};

/** The one model priced by prompt length. */
const HAIKU_5_5 = {
  longPrompt: 100_000,
  short: { input: 0.1, output: 0.5, cacheRead: 0.1 },
  long: { input: 0.5, output: 2.5, cacheRead: 0.1 },
};

function rateOf(model: string, context: number): Rate | undefined {
  const name = model.replace(/-\d{8}$/, "");
  if (name === "claude-haiku-5-5") {
    return context > HAIKU_5_5.longPrompt ? HAIKU_5_5.long : HAIKU_5_5.short;
  }
  return RATES[name];
}

/** Dollars at API prices, per kind of token. */
export interface Cost {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

export const NO_COST: Cost = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };

/** What a call costs at API prices: one unit to compare models. Undefined when the model has no known price. */
export function costOf(call: { model: string; fast: boolean; tokens: Tokens }): Cost | undefined {
  const { tokens } = call;
  const rate = rateOf(call.model, contextOf(tokens));
  if (!rate) return undefined;
  const speed = call.fast ? FAST : 1;
  const input = (rate.input * speed) / 1e6;
  return {
    input: tokens.input * input,
    cacheRead: tokens.cacheRead * input * rate.cacheRead,
    cacheWrite:
      (tokens.cacheWrite5m * CACHE_WRITE_5M + tokens.cacheWrite1h * CACHE_WRITE_1H) * input,
    output: (tokens.output * rate.output * speed) / 1e6,
  };
}

export function totalCost(cost: Cost): number {
  return cost.input + cost.cacheRead + cost.cacheWrite + cost.output;
}

export function addCost(a: Cost, b: Cost): Cost {
  return {
    input: a.input + b.input,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    output: a.output + b.output,
  };
}
