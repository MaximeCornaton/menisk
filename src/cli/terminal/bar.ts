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

export interface Placed {
  /** Which label. */
  label: number;
  /** The first cell it takes. */
  at: number;
}

/** What is left between two labels of a row. */
const BETWEEN = 2;

/**
 * Where each label goes under the bar: at the start of its part when it can, else after the label before it, else
 * on a row of its own. No label starts beyond `room`; a label wider than what is left is cut by whoever draws it.
 */
export function placeLabels(
  labels: readonly { at: number; width: number }[],
  room: number,
): Placed[][] {
  const rows: { next: number; placed: Placed[] }[] = [];
  labels.forEach(({ at, width }, label) => {
    for (const row of rows) {
      const here = Math.max(at, row.next);
      if (here + width <= room) {
        row.placed.push({ label, at: here });
        row.next = here + width + BETWEEN;
        return;
      }
    }
    const here = Math.max(0, Math.min(at, room - width));
    rows.push({ next: here + width + BETWEEN, placed: [{ label, at: here }] });
  });
  return rows.map((row) => row.placed);
}
