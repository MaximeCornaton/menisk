import { DAY } from "./units.ts";

/** Menisk asks which version is the latest once a day at most: it is a courtesy, never a cost. */
export const CHECK_EVERY = DAY;

/**
 * Whether to ask now. A time in the future (the clock was set back) counts as due: otherwise the
 * question would wait for as long as the clock was wrong.
 */
export function isDue(askedAt: number | null, now: number): boolean {
  return askedAt === null || askedAt > now || now - askedAt >= CHECK_EVERY;
}
