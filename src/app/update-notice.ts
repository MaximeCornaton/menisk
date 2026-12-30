import { clock } from "../adapters/clock.ts";
import type { Release } from "../adapters/release.ts";
import type { Act } from "../domain/acts.ts";
import type { StoredQueue } from "../domain/stored-queue.ts";
import { isDue } from "../domain/update-check.ts";
import { isNewer } from "../domain/version.ts";
import { latestVersion } from "./latest-release.ts";
import { blocking } from "./while-busy.ts";

/** Longer would make `menisk status` wait for the network. */
export const NOTICE_TIMEOUT = 1500;

/** What of the queue the update check takes. */
export type UpdateStore = Pick<StoredQueue, "writeAct" | "hasQueue" | "updates">;

/** What is known of the update check, and whether the day's question is due for who asks. */
export interface Notice {
  now: number;
  due: boolean;
  known: string | null;
}

/**
 * The one exclusive act of `status`: it brings a queue that is there to the current schema and, in the same
 * transaction, reads the update check. It writes nothing of it, so that no failure of a courtesy takes the queue
 * with it. With `ask`, the question is due once a day. No check is wanted when `check` is undefined, and with no
 * queue there is none at all: a check that cannot be remembered would ask at every `status`. Whether there is a
 * queue is asked before the act, which may not look for a file.
 */
export function readUpdateCheck(
  store: UpdateStore,
  act: Act,
  check: { ask: boolean; now?: number } | undefined,
): Notice | undefined {
  const wanted = check && store.hasQueue() ? check : undefined;
  return blocking(act, (attempt) =>
    store.writeAct(attempt, () => wanted && noticeIn(store, wanted)),
  );
}

/** Inside an act. */
function noticeIn(
  store: UpdateStore,
  { ask, now = clock.now().wall }: { ask: boolean; now?: number },
): Notice {
  const last = store.updates.updateCheck();
  return { now, due: ask && isDue(last?.askedAt ?? null, now), known: last?.latest ?? null };
}

/**
 * Claims the day's question in the transaction that finds it still due, so that two `status` at that moment ask
 * once. A question that failed counts as asked: it is repeated the next day, not at every `status`.
 */
function claimQuestion(store: UpdateStore, act: Act, now: number): boolean {
  return blocking(act, (attempt) =>
    store.writeAct(attempt, () => {
      if (!isDue(store.updates.updateCheck()?.askedAt ?? null, now)) return false;
      store.updates.saveUpdateCheck(now, null);
      return true;
    }),
  );
}

/** The newer version to tell of, if one is known, asked first when it is due. Store errors reach the caller. */
export async function newerVersion(
  store: UpdateStore,
  act: Act,
  { now, due, known }: Notice,
  release: Release,
  current: string,
): Promise<string | undefined> {
  let latest = known;
  if (due && claimQuestion(store, act, now)) {
    const answer = await latestVersion(release, NOTICE_TIMEOUT).catch(() => null);
    if (answer !== null) {
      blocking(act, (attempt) =>
        store.writeAct(attempt, () => store.updates.saveUpdateCheck(now, answer)),
      );
    }
    latest = answer ?? latest;
  }
  return latest !== null && isNewer(latest, current) ? latest : undefined;
}
