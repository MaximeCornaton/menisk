import { elapsed } from "./history.ts";

/**
 * One look at time. `wall` places an event in the calendar and orders events. `awake` counts the milliseconds the
 * machine has run since it started, and stops while it sleeps: it is the only one that measures how long
 * something lasted, since a machine that sleeps runs nothing and serves nobody. Only readings of one boot compare.
 */
export interface Reading {
  wall: number;
  awake: number;
}

/** What passed between two readings, as each clock tells it. */
export interface Span {
  wall: number;
  awake: number;
}

export function spanBetween(from: Reading, to: Reading): Span {
  return { wall: elapsed(from.wall, to.wall), awake: elapsed(from.awake, to.awake) };
}

/**
 * Awake milliseconds since a stamp, null when there is none: a row that an older menisk wrote has no awake stamp,
 * and what it lasted is not known. The one rule for a missing stamp; `hasLasted` and the views read it.
 */
export function awakeSince(stamp: number | null, awake: number): number | null {
  return stamp === null ? null : elapsed(stamp, awake);
}

/** Whether `milliseconds` of awake time have passed since a stamp. A stamp that is missing counts as passed: in doubt the place is freed. */
export function hasLasted(stamp: number | null, awake: number, milliseconds: number): boolean {
  return (awakeSince(stamp, awake) ?? Number.POSITIVE_INFINITY) >= milliseconds;
}
