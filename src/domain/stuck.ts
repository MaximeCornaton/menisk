import type { ProcessIdentity } from "./processes.ts";

/**
 * Those still leaving at a second look: a program that ends gives its memory back in an instant, so one seen twice on
 * its way out is held there. A pid given to another program in between is not the same one.
 */
export function stuckSince(
  before: readonly ProcessIdentity[],
  now: readonly ProcessIdentity[],
): ProcessIdentity[] {
  const born = new Map(before.map((one) => [one.pid, one.born]));
  return now.filter((one) => born.get(one.pid) === one.born);
}
