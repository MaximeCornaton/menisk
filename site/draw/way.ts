// The way of a thing that moves on a drawing: straight stretches from point to point. Its line and the places along it
// are worked out from the points, so that they stand the same before the page is laid out as after.

export type Point = readonly [x: number, y: number];

/** The way as the `d` of a path. */
export const pathOf = (way: readonly Point[]): string =>
  `M${way.map(([x, y]) => `${x} ${y}`).join("L")}`;

/** The place at `part` of the way, from 0, its start, to 1, its end. */
export function placeAlong(way: readonly Point[], part: number): { x: number; y: number } {
  const stretches = way.slice(1).map((to, index) => {
    const from = way[index] ?? to;
    return { from, to, length: Math.hypot(to[0] - from[0], to[1] - from[1]) };
  });
  let left = part * stretches.reduce((all, { length }) => all + length, 0);
  for (const [index, { from, to, length }] of stretches.entries()) {
    if (left <= length || index === stretches.length - 1) {
      const done = left / length;
      return { x: from[0] + (to[0] - from[0]) * done, y: from[1] + (to[1] - from[1]) * done };
    }
    left -= length;
  }
  throw new Error("a way goes from one point to another");
}
