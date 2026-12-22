import type { UpdateMemo } from "../adapters/queue-store.ts";
import type { Release } from "../adapters/release.ts";
import { isDue } from "../domain/update-check.ts";
import { isNewer } from "../domain/version.ts";
import { latestVersion } from "./latest-release.ts";

/** Longer would make `menisk status` wait for the network. */
export const NOTICE_TIMEOUT = 1500;

/**
 * The newer version to tell of, if one is known. With `ask`, it asks at most once a day, and a question that
 * failed counts as asked: it is repeated the next day, not at every `status`. The day is claimed in the
 * transaction that finds it due, so two `status` at that moment ask once. Without `ask` it only tells what
 * is remembered and writes nothing. With no queue it asks as it would and remembers nothing. Store errors
 * reach the caller.
 */
export async function newerVersion(
  memo: UpdateMemo,
  release: Release,
  current: string,
  { ask, now = Date.now() }: { ask: boolean; now?: number },
): Promise<string | undefined> {
  const { last, claimed } = ask
    ? memo.claim((remembered) => isDue(remembered?.askedAt ?? null, now), now)
    : { last: memo.recall(), claimed: false };
  let known = last?.latest ?? null;
  if (claimed) {
    const answer = await latestVersion(release, NOTICE_TIMEOUT).catch(() => null);
    if (answer !== null) memo.save(now, answer);
    known = answer ?? known;
  }
  return known !== null && isNewer(known, current) ? known : undefined;
}
