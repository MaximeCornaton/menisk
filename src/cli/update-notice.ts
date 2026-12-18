import type { QueueStore } from "../adapters/queue-store.ts";
import { releaseOf } from "../adapters/release.ts";
import { newerVersion } from "../app/update-notice.ts";
import { versionNumber } from "./version.ts";

/** Set to anything but nothing, `menisk status` never asks which version is the latest. */
export const NO_CHECK = "MENISK_NO_UPDATE_CHECK";

/** One line when a newer version is out. Whatever goes wrong is silent: it is a courtesy. */
export async function updateNotice(store: QueueStore): Promise<string | undefined> {
  if (process.env[NO_CHECK]) return undefined;
  try {
    const latest = await newerVersion(store, releaseOf(process.env), versionNumber);
    return latest && `menisk ${latest} is out (you have ${versionNumber}): menisk update`;
  } catch {
    return undefined;
  }
}
