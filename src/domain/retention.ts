/**
 * What time keeps of the queue. A stamp is recent for the life of its kind: what is recent is read, and what is not,
 * too old or dated ahead of the clock alike, is not read and may be removed. No clock is taken to be right: a write
 * removes a bounded number of rows, so what a wrong one destroys grows with the writes made under it, and no single
 * write empties anything.
 */

/** Rows a write removes at most: the smallest number above the one row it writes, so that a backlog shrinks. */
export const REMOVED_PER_WRITE = 2;

/** A stretch of the calendar, from one moment to another, in epoch milliseconds. */
export interface Window {
  since: number;
  until: number;
}

/** The stamps that are recent at `now`: after `since`, and up to `until` included. */
export const recentWindow = (life: number, now: number): Window => ({
  since: now - life,
  until: now,
});

export function isRecent(at: number, life: number, now: number): boolean {
  const { since, until } = recentWindow(life, now);
  return since < at && at <= until;
}
