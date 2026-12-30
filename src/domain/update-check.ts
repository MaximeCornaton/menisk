import { isRecent } from "./retention.ts";
import { DAY } from "./units.ts";

/** Menisk asks which version is the latest once a day at most: it is a courtesy, never a cost. */
export const CHECK_EVERY = DAY;

/**
 * Whether to ask now. A time dated ahead (the clock was set back) is not recent, so it counts as due: otherwise the
 * question would wait for as long as the clock was wrong.
 */
export function isDue(askedAt: number | null, now: number): boolean {
  return askedAt === null || !isRecent(askedAt, CHECK_EVERY, now);
}
