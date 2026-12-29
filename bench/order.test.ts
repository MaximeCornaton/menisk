import { expect, test } from "bun:test";
import { orderOf } from "./order.ts";

test("six rounds of three contenders are the six orders", () => {
  const all = [1, 2, 3, 4, 5, 6].map((round) => orderOf(["a", "b", "c"], round).join(""));
  expect(new Set(all).size).toBe(6);
  expect(orderOf(["a", "b", "c"], 7)).toEqual(orderOf(["a", "b", "c"], 1));
});
