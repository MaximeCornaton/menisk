import type { QueueStore } from "../adapters/queue-store.ts";
import { releaseOf } from "../adapters/release.ts";
import { type Claim, claimUpdateCheck, newerVersion } from "../app/update-notice.ts";
import type { Act } from "../domain/acts.ts";
import { type Block, b, v } from "./terminal/blocks.ts";
import { versionNumber } from "./version.ts";

/** Set to anything but nothing, `menisk status` never asks which version is the latest. */
export const NO_CHECK = "MENISK_NO_UPDATE_CHECK";

/**
 * The one exclusive act of `status`, with the claim of the update check, none when it is turned off. Only a person at
 * a terminal makes it ask the network; the others read what is remembered.
 */
export function claimNotice(store: QueueStore, act: Act, ask: boolean): Claim | undefined {
  return claimUpdateCheck(store, act, process.env[NO_CHECK] ? undefined : { ask });
}

/** The newer version Menisk knows of, undefined when none is or whatever goes wrong: it is a courtesy. */
export async function newerThanThis(
  store: QueueStore,
  act: Act,
  claim: Claim | undefined,
): Promise<string | undefined> {
  if (!claim) return undefined;
  try {
    return await newerVersion(store, act, claim, releaseOf(process.env), versionNumber);
  } catch {
    return undefined;
  }
}

/** The line for a person: they decide to update, so only they are told what to type. */
export const noticeOf = (latest: string): Block =>
  b.note([`menisk ${latest} is out (you have ${versionNumber}): `, v.name("menisk update")]);
