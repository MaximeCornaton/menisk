/** A list that has a first item: the type says what the code that built it knows. */
export type NonEmpty<T> = [T, ...T[]];

/** The items cut into runs of neighbours that `same` says are alike: [a, a, b, a] gives [[a, a], [b], [a]]. */
export function runsOf<T>(
  items: readonly T[],
  same: (before: T, item: T) => boolean,
): NonEmpty<T>[] {
  const runs: NonEmpty<T>[] = [];
  for (const item of items) {
    const run = runs.at(-1);
    const before = run?.at(-1);
    if (run && before !== undefined && same(before, item)) run.push(item);
    else runs.push([item]);
  }
  return runs;
}
