/**
 * The arithmetic of a bar cut into parts, in cells: pure, and tested without a terminal. A bar shows shares of
 * a memory, so it cannot lie about a small one: a part that holds some memory keeps at least one cell, and the
 * cells always add up to the width.
 */

/** The cells of each part, in proportion to its memory, adding up to `width` when any part holds memory. */
export function cellsOf(sizes: readonly number[], width: number): number[] {
  const total = sizes.reduce((sum, size) => sum + Math.max(0, size), 0);
  if (total <= 0 || width <= 0) return sizes.map(() => 0);
  const exact = sizes.map((size) => (Math.max(0, size) / total) * width);
  const cells = exact.map((share, at) =>
    sizes[at] && sizes[at] > 0 ? Math.max(1, Math.floor(share)) : 0,
  );
  const byRemainder = (a: number, b: number) =>
    (exact[b] ?? 0) - (cells[b] ?? 0) - ((exact[a] ?? 0) - (cells[a] ?? 0));
  const held = cells.map((_, at) => at).filter((at) => (cells[at] ?? 0) > 0);
  for (let sum = cells.reduce((a, b) => a + b, 0); sum < width; sum++) {
    const [first] = [...held].sort(byRemainder);
    if (first !== undefined) cells[first] = (cells[first] ?? 0) + 1;
  }
  for (let sum = cells.reduce((a, b) => a + b, 0); sum > width; sum--) {
    const [widest] = held
      .filter((at) => (cells[at] ?? 0) > 1)
      .sort((a, b) => (cells[b] ?? 0) - (cells[a] ?? 0));
    if (widest === undefined) break;
    cells[widest] = (cells[widest] ?? 0) - 1;
  }
  return cells;
}
