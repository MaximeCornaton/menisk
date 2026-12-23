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

/**
 * The newer version to tell of, if one is known. With `ask`, it asks at most once a day, and a question that
 * failed counts as asked: it is repeated the next day, not at every `status`. The day is claimed in the
 * transaction that finds it due, so two `status` at that moment ask once. Without `ask` it only tells what
 * is remembered and writes nothing. With no queue there is no check at all: a check that cannot be
 * remembered would ask at every `status`. Store errors reach the caller.
 */
export async function newerVersion(
  store: QueueStore,
  act: Act,
  release: Release,
  current: string,
  { ask, now = clock.now().wall }: { ask: boolean; now?: number },
): Promise<string | undefined> {
  if (!store.hasQueue()) return undefined;
  const { last, claimed } = blocking(act, (attempt) =>
    store.writeAct(attempt, () => {
      const last = store.updateCheck();
      const claimed = ask && isDue(last?.askedAt ?? null, now);
      if (claimed) store.saveUpdateCheck(now, null);
      return { last, claimed };
    }),
  );
  let known = last?.latest ?? null;
  if (claimed) {
    const answer = await latestVersion(release, NOTICE_TIMEOUT).catch(() => null);
    if (answer !== null) {
      blocking(act, (attempt) => store.writeAct(attempt, () => store.saveUpdateCheck(now, answer)));
    }
    known = answer ?? known;
  }
  return known !== null && isNewer(known, current) ? known : undefined;
}
