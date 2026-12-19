import { describe, expect, test } from "bun:test";
import { cellsOf, placeLabels } from "../../src/cli/terminal/bar.ts";

const total = (cells: number[]) => cells.reduce((sum, one) => sum + one, 0);

describe("the cells of a bar", () => {
  test("are in proportion and add up to the width", () => {
    expect(cellsOf([4.5, 3, 2.5], 20)).toEqual([9, 6, 5]);
  });

  test("keep one cell for a part that holds some memory, and none for one that holds none", () => {
    const cells = cellsOf([100, 0.01, 0], 30);
    expect(cells[1]).toBe(1);
    expect(cells[2]).toBe(0);
    expect(total(cells)).toBe(30);
  });

  test("add up to the width whatever the sizes, when each part can have a cell", () => {
    for (const sizes of [[1, 1, 1], [0.3, 0.3, 9], [5], [2, 2, 2, 2, 2, 2, 2]])
      for (const width of [7, 33, 60]) expect(total(cellsOf(sizes, width))).toBe(width);
  });

  test("draw nothing when there is no memory or no room", () => {
    expect(cellsOf([0, 0], 10)).toEqual([0, 0]);
    expect(cellsOf([1, 2], 0)).toEqual([0, 0]);
  });
});

describe("the labels under a bar", () => {
  test("stay on one row when they fit, at the start of their part", () => {
    expect(
      placeLabels(
        [
          { at: 0, width: 5 },
          { at: 10, width: 5 },
        ],
        40,
      ),
    ).toEqual([
      [
        { label: 0, at: 0 },
        { label: 1, at: 10 },
      ],
    ]);
  });

  test("move to a row of their own when they would touch", () => {
    const rows = placeLabels(
      [
        { at: 0, width: 25 },
        { at: 5, width: 25 },
      ],
      40,
    );
    expect(rows).toHaveLength(2);
  });

  test("never start beyond the room", () => {
    for (const row of placeLabels([{ at: 38, width: 9 }], 40))
      for (const { at } of row) expect(at + 9).toBeLessThanOrEqual(40);
  });
});
