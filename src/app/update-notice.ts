import { clock } from "../adapters/clock.ts";
import type { QueueStore } from "../adapters/queue-store.ts";
import type { Release } from "../adapters/release.ts";
import type { Act } from "../domain/acts.ts";
import { isDue } from "../domain/update-check.ts";
import { isNewer } from "../domain/version.ts";
import { latestVersion } from "./latest-release.ts";
import { blocking } from "./while-busy.ts";

/** Longer would make `menisk status` wait for the network. */
export const NOTICE_TIMEOUT = 1500;

/** What the act found of the update check: what is remembered, and whether this process is the one that asks. */
export interface Claim {
  now: number;
  asks: boolean;
  known: string | null;
}

/**
 * The one exclusive act of `status`: it brings a queue that is there to the current schema and, in the same
 * transaction, claims the day's question. With `ask`, it is asked at most once a day, and a question that failed
 * counts as asked: it is repeated the next day, not at every `status`. The day is claimed in the transaction that
 * finds it due, so two `status` at that moment ask once. Without `ask` nothing is written. No check is wanted when
 * `check` is undefined, and with no queue there is none at all: a check that cannot be remembered would ask at every
 * `status`. Whether there is a queue is asked before the act, which may not look for a file.
 */
export function claimUpdateCheck(
  store: QueueStore,
  act: Act,
  check: { ask: boolean; now?: number } | undefined,
): Claim | undefined {
  const wanted = check && store.hasQueue() ? check : undefined;
  return blocking(act, (attempt) => store.writeAct(attempt, () => wanted && claim(store, wanted)));
}

/** Inside the act. */
function claim(store: QueueStore, { ask, now = clock.now().wall }: { ask: boolean; now?: number }) {
  const last = store.updateCheck();
  const asks = ask && isDue(last?.askedAt ?? null, now);
  if (asks) store.saveUpdateCheck(now, null);
  return { now, asks, known: last?.latest ?? null };
}

/** The newer version to tell of, if one is known, asked first when the claim says so. Store errors reach the caller. */
export async function newerVersion(
  store: QueueStore,
  act: Act,
  { now, asks, known }: Claim,
  release: Release,
  current: string,
): Promise<string | undefined> {
  let latest = known;
  if (asks) {
    const answer = await latestVersion(release, NOTICE_TIMEOUT).catch(() => null);
    if (answer !== null) {
      blocking(act, (attempt) => store.writeAct(attempt, () => store.saveUpdateCheck(now, answer)));
    }
    latest = answer ?? latest;
  }
  return latest !== null && isNewer(latest, current) ? latest : undefined;
}
