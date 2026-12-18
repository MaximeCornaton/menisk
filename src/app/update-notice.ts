import type { QueueStore } from "../adapters/queue-store.ts";
import type { Release } from "../adapters/release.ts";
import { isDue } from "../domain/update-check.ts";
import { isNewer } from "../domain/version.ts";
import { latestVersion } from "./latest-release.ts";

/** Longer would make `menisk status` wait for the network. */
export const NOTICE_TIMEOUT = 1500;

/**
 * The newer version to tell of, if one is known. It asks at most once a day, and a question that failed
 * counts as asked: it is repeated the next day, not at every `status`. Store errors reach the caller.
 */
export async function newerVersion(
  store: QueueStore,
  release: Release,
  current: string,
  now = Date.now(),
): Promise<string | undefined> {
  const last = store.transaction(() => store.updateCheck());
  let known = last?.latest ?? null;
  if (isDue(last?.askedAt ?? null, now)) {
    const answer = await latestVersion(release, NOTICE_TIMEOUT).catch(() => null);
    store.transaction(() => store.saveUpdateCheck(now, answer));
    known = answer ?? known;
  }
  return known !== null && isNewer(known, current) ? known : undefined;
}
