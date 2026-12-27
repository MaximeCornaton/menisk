import { expect, test } from "bun:test";
import { stuckSince } from "../../src/domain/stuck.ts";

const one = (pid: number, born: string) => ({ pid, born });

test.each([
  ["seen twice, it is stuck", [one(1, "a")], [one(1, "a")], [1]],
  ["gone at the second look, it was only ending", [one(1, "a")], [], []],
  ["new at the second look, it may be only ending", [], [one(1, "a")], []],
  ["another program was given its pid", [one(1, "a")], [one(1, "b")], []],
])("%s", (_, before, now, stuck) => {
  expect(stuckSince(before, now).map(({ pid }) => pid)).toEqual(stuck);
});
