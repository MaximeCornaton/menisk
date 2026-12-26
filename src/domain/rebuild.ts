import { type Call, contextOf } from "./call.ts";
import { priceOf, totalCost } from "./prices.ts";
import { HOUR, MINUTE } from "./units.ts";

/**
 * A rebuild: context the previous call had already put in the cache, paid again at the write price.
 * "expired": the conversation stayed idle longer than its cache lives. "changed": anything else
 * (another model, fast mode turned on or off, an edited prefix).
 */
export interface Rebuild {
  cause: "expired" | "changed";
  tokens: number;
  idleMs: number;
  /** Dollars paid above the price of reading the same tokens from the cache. */
  cost: number;
}

/** The life of the longer of the two caches the API sells. */
export const ONE_HOUR_CACHE_LIFE = HOUR;

/** How long the cache written or refreshed by this call lives. */
function cacheLife(call: Call, inherited: number): number {
  if (call.tokens.cacheWrite1h > 0) return ONE_HOUR_CACHE_LIFE;
  if (call.tokens.cacheWrite5m > 0) return 5 * MINUTE;
  return inherited;
}

/** Whether both calls read one cache: each model has its own, and one for each of its speeds. */
const shareCache = (a: Call, b: Call): boolean => a.model === b.model && a.fast === b.fast;

/** The rebuilds of one conversation, by call id. Calls are in time order. */
export function rebuildsOf(calls: readonly Call[]): Map<string, Rebuild> {
  const rebuilds = new Map<string, Rebuild>();
  let previous: Call | undefined;
  let life = 5 * MINUTE;
  for (const call of calls) {
    if (previous) {
      const rebuild = rebuildBetween(previous, call, life);
      if (rebuild) rebuilds.set(call.id, rebuild);
    }
    life = cacheLife(call, life);
    previous = call;
  }
  return rebuilds;
}

function rebuildBetween(previous: Call, call: Call, life: number): Rebuild | undefined {
  const cached = contextOf(previous.tokens) - previous.tokens.input;
  // A smaller context is a compaction or a cleared history: its content is new, nothing is paid twice.
  if (contextOf(call.tokens) < cached) return undefined;
  const written = call.tokens.cacheWrite5m + call.tokens.cacheWrite1h;
  const tokens = Math.min(cached - call.tokens.cacheRead, written);
  if (tokens <= 0) return undefined;
  const idleMs = call.at - previous.at;
  return {
    cause: shareCache(previous, call) && idleMs > life ? "expired" : "changed",
    tokens,
    idleMs,
    cost: extraCost(call, tokens, written),
  };
}

function extraCost(call: Call, rebuilt: number, written: number): number {
  const share = rebuilt / written;
  const { cacheWrite5m, cacheWrite1h } = call.tokens;
  const paid = priceOf(call);
  const read = priceOf({
    ...call,
    tokens: {
      ...call.tokens,
      cacheRead: call.tokens.cacheRead + rebuilt,
      cacheWrite5m: cacheWrite5m * (1 - share),
      cacheWrite1h: cacheWrite1h * (1 - share),
    },
  });
  return paid.is === "unknown" || read.is === "unknown"
    ? 0
    : totalCost(paid.cost) - totalCost(read.cost);
}
