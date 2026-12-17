import { type Call, contextOf } from "./call.ts";
import { addCost, type Cost, costOf, NO_COST, totalCost } from "./prices.ts";
import { rebuildsOf } from "./rebuild.ts";

export interface Usage {
  calls: number;
  cost: Cost;
  /** Average tokens read per call. */
  context: number;
  /** Dollars paid again for context the cache had already held, by cause. */
  rebuilt: { expired: number; changed: number };
  /** Calls whose model has no known price: counted, never priced at zero in silence. */
  unpriced: number;
}

export interface UsageGroup {
  key: string;
  usage: Usage;
}

/**
 * Usage per group, the most expensive first. Calls made before `since` are not counted: they only
 * tell whether the first call of the window had to rebuild its cache.
 */
export function usageBy(
  calls: readonly Call[],
  since: number,
  keyOf: (call: Call) => string,
): UsageGroup[] {
  const groups = new Map<string, Usage & { contextSum: number }>();
  for (const conversation of byConversation(calls)) {
    const rebuilds = rebuildsOf(conversation);
    for (const call of conversation) {
      if (call.at < since) continue;
      const key = keyOf(call);
      const usage = groups.get(key) ?? empty();
      groups.set(key, usage);
      const cost = costOf(call);
      const rebuild = rebuilds.get(call.id);
      usage.calls += 1;
      usage.contextSum += contextOf(call.tokens);
      if (cost) usage.cost = addCost(usage.cost, cost);
      else usage.unpriced += 1;
      if (rebuild) usage.rebuilt[rebuild.cause] += rebuild.cost;
    }
  }
  return [...groups]
    .map(([key, { contextSum, ...usage }]) => ({
      key,
      usage: { ...usage, context: contextSum / usage.calls },
    }))
    .sort((a, b) => totalCost(b.usage.cost) - totalCost(a.usage.cost));
}

function empty(): Usage & { contextSum: number } {
  return {
    calls: 0,
    cost: NO_COST,
    context: 0,
    contextSum: 0,
    rebuilt: { expired: 0, changed: 0 },
    unpriced: 0,
  };
}

function byConversation(calls: readonly Call[]): Call[][] {
  const conversations = Map.groupBy(calls, (call) => call.conversation);
  return [...conversations.values()].map((list) => list.sort((a, b) => a.at - b.at));
}
