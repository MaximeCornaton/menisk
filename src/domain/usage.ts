import { type Call, contextOf } from "./call.ts";
import { addCost, type Cost, NO_COST, priceOf, totalCost } from "./prices.ts";
import { rebuildsOf } from "./rebuild.ts";

export interface Usage {
  calls: number;
  cost: Cost;
  /** Average tokens read per call. */
  context: number;
  /** Dollars paid again for context the cache had already held, by cause. */
  rebuilt: { expired: number; changed: number };
  /** The models that have no price of their own, each with the one whose price it took: `cost` then estimates. */
  pricedAs: Record<string, string>;
  /** Which of the amounts paid again hold such a price. */
  rebuiltEstimated: { expired: boolean; changed: boolean };
  /** Calls whose model has no known price: counted, never priced at zero in silence. */
  unpriced: number;
  /** The models of those calls, each named once. */
  unpricedModels: string[];
}

export interface UsageGroup {
  key: string;
  usage: Usage;
}

/** The days that are looked at, from one moment of the calendar to another. */
export interface Window {
  since: number;
  until: number;
}

/** Whether an amount of these calls holds the price of another model. */
export const isEstimated = ({ pricedAs }: Usage): boolean => Object.keys(pricedAs).length > 0;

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
      const price = priceOf(call);
      const rebuild = rebuilds.get(call.id);
      usage.calls += 1;
      usage.contextSum += contextOf(call.tokens);
      if (price.is === "unknown") {
        usage.unpriced += 1;
        if (!usage.unpricedModels.includes(call.model)) usage.unpricedModels.push(call.model);
      } else usage.cost = addCost(usage.cost, price.cost);
      if (price.is === "estimated") usage.pricedAs[call.model] = price.as;
      if (rebuild) {
        usage.rebuilt[rebuild.cause] += rebuild.cost;
        if (price.is === "estimated") usage.rebuiltEstimated[rebuild.cause] = true;
      }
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
    pricedAs: {},
    rebuiltEstimated: { expired: false, changed: false },
    unpriced: 0,
    unpricedModels: [],
  };
}

/** The calls of each conversation, in time order. */
export function byConversation(calls: readonly Call[]): Call[][] {
  const conversations = Map.groupBy(calls, (call) => call.conversation);
  return [...conversations.values()].map((list) => list.sort((a, b) => a.at - b.at));
}
