// The order in which the contenders of a round run, on one machine: every order in turn, so that in each block of as
// many rounds as there are orders, each contender runs as often first, second and last.

const orders = <T>(items: readonly T[]): T[][] =>
  items.length <= 1
    ? [[...items]]
    : items.flatMap((item, at) =>
        orders(items.filter((_, n) => n !== at)).map((rest) => [item, ...rest]),
      );

/** The order of one round, from 1. */
export function orderOf<T>(items: readonly T[], round: number): T[] {
  const all = orders(items);
  return all[(round - 1) % all.length] ?? [];
}
