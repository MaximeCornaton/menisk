import { describe, expect, test } from "bun:test";
import { barDrawing, cellsOf } from "../../src/cli/terminal/bar.ts";
import { b, type Value, v } from "../../src/cli/terminal/blocks.ts";
import { penOf } from "../../src/cli/terminal/pen.ts";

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

describe("the key of a bar", () => {
  test("has each of its values written once, for the columns and for the lines", () => {
    const pen = penOf({ columns: 80, color: false, unicode: true, home: "", project: (to) => to });
    const figures = [v.size(4), v.size(3), v.size(8), v.size(2)] as const;
    const [reserved, used, of, alone] = figures;
    const [first, second] = [v.text("tsc"), v.command("vite build")] as const;
    const block = b.bar([
      { gb: 4, look: "job", key: { name: first, reserved, used, of } },
      { gb: 2, look: "job", key: { name: second, reserved: alone } },
    ]);
    if (block.kind !== "bar") throw new Error("not a bar");
    const asked: Value[] = [];
    barDrawing(block, {
      ...pen,
      written: (value) => {
        asked.push(value);
        return pen.written(value);
      },
    });
    expect(asked).toEqual([first, reserved, used, of, second, alone]);
  });
});
