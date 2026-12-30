import type { Call, Tokens } from "./call.ts";
import { priceOf, totalCost } from "./prices.ts";
import { ONE_HOUR_CACHE_LIFE, type Rebuild, rebuildsOf } from "./rebuild.ts";
import type { Window } from "./retention.ts";
import { DAY } from "./units.ts";
import { byConversation, isEstimated, usageBy } from "./usage.ts";

/** A type of conversation whose calls would have cost less with a cache of one hour, in dollars. */
export interface OneHourSaving {
  type: string;
  /** What its calls of the window cost. */
  paid: number;
  /** How much less they would have cost: the same calls, at the prices of that cache. */
  saving: number;
  /** Whether a call took the price of another model: both amounts then estimate. */
  estimated: boolean;
}

/**
 * What a saving is worth saying from: this share of what the type cost, and this many dollars. A smaller share often
 * became a loss in the week that followed.
 */
const LEAST_SHARE = 0.1;
const LEAST_SAVING = 1;
/** The two above were chosen on windows of seven days: a shorter one is not judged. */
export const LEAST_WINDOW = 7 * DAY;

/**
 * The types to advise a cache of one hour, the largest saving first, or nothing when the window is too short to judge.
 * As for `usageBy`, a call made before the window only tells of the pause of the next one.
 */
export function oneHourCache(
  calls: readonly Call[],
  { since, until }: Window,
  typeOf: (call: Call) => string,
): OneHourSaving[] | undefined {
  if (until - since < LEAST_WINDOW) return undefined;
  const callsOf = Map.groupBy(calls, typeOf);
  return usageBy(calls, since, typeOf)
    .map(({ key, usage }) => ({
      type: key,
      paid: totalCost(usage.cost),
      saving: savingOf(callsOf.get(key) ?? [], since),
      estimated: isEstimated(usage),
    }))
    .filter(({ paid, saving }) => saving >= Math.max(LEAST_SAVING, LEAST_SHARE * paid))
    .sort((a, b) => b.saving - a.saving);
}

/** What the calls of one type would have cost less under a cache of one hour: below zero when more. */
function savingOf(calls: readonly Call[], since: number): number {
  if (alreadyOneHour(calls)) return 0;
  let saving = 0;
  for (const conversation of byConversation(calls)) {
    const rebuilds = rebuildsOf(conversation);
    for (const call of conversation) {
      if (call.at < since) continue;
      const paid = priceOf(call);
      const other = priceOf({ ...call, tokens: underOneHour(call.tokens, rebuilds.get(call.id)) });
      if (paid.is === "unknown" || other.is === "unknown") continue;
      saving += totalCost(paid.cost) - totalCost(other.cost);
    }
  }
  return saving;
}

/** Whether the last cache these calls wrote is one of an hour: the setting is then in place. */
function alreadyOneHour(calls: readonly Call[]): boolean {
  const last = calls
    .filter(({ tokens }) => tokens.cacheWrite5m + tokens.cacheWrite1h > 0)
    .reduce<Call | undefined>((a, b) => (a && a.at > b.at ? a : b), undefined);
  return last !== undefined && last.tokens.cacheWrite1h > 0;
}

/** The tokens of a call as a cache of one hour would have billed them: none is added or taken. */
function underOneHour(tokens: Tokens, rebuild: Rebuild | undefined): Tokens {
  const alive = rebuild?.cause === "expired" && rebuild.idleMs <= ONE_HOUR_CACHE_LIFE;
  const kept = alive ? Math.min(rebuild.tokens, tokens.cacheWrite5m) : 0;
  return {
    ...tokens,
    cacheRead: tokens.cacheRead + kept,
    cacheWrite5m: 0,
    cacheWrite1h: tokens.cacheWrite1h + tokens.cacheWrite5m - kept,
  };
}
