import { expect, test } from "bun:test";
import { pathOf, placeAlong } from "../site/draw/way.ts";

// The way of a thing that moves on a drawing (site/draw/way.ts), here one with a corner: 30 along, then 10 down.
const WAY = [
  [0, 0],
  [30, 0],
  [30, 10],
] as const;

test("a way is drawn from point to point", () => {
  expect(pathOf(WAY)).toBe("M0 0L30 0L30 10");
});

test.each([
  [0, { x: 0, y: 0 }],
  [0.5, { x: 20, y: 0 }],
  [0.75, { x: 30, y: 0 }],
  [0.875, { x: 30, y: 5 }],
  [1, { x: 30, y: 10 }],
])("at %p of it, a thing has gone that part of its whole length", (part, place) => {
  expect(placeAlong(WAY, part)).toEqual(place);
});

test("there and back, it is at the far end half way", () => {
  expect(placeAlong([...WAY, ...WAY.toReversed().slice(1)], 0.5)).toEqual({ x: 30, y: 10 });
});

test("one point is no way", () => {
  expect(() => placeAlong([[0, 0]], 0)).toThrow("from one point to another");
});
