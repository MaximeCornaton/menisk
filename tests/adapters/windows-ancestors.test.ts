import { expect, test } from "bun:test";
import { ancestorsOf } from "../../src/adapters/windows/ancestors.ts";

/** A tree as the system tells it: pid to [parent, start]. */
const system = (tree: Record<number, [number, string]>) => ({
  startOf: (pid: number) => tree[pid]?.[1],
  parentOf: (pid: number) => tree[pid]?.[0],
});

test("the processes above one, nearest first, with their start", () => {
  const reads = system({ 30: [20, "300"], 20: [10, "200"], 10: [0, "100"] });
  expect(ancestorsOf(30, reads)).toEqual([
    { pid: 20, born: "200" },
    { pid: 10, born: "100" },
  ]);
});

test("a parent that has gone, or never was, ends the list: nothing is said of what cannot be read", () => {
  expect(ancestorsOf(30, system({ 30: [20, "300"] }))).toEqual([]);
  expect(ancestorsOf(30, system({}))).toEqual([]);
});

test("a parent that started after its child is another process with the same pid, and ends the list", () => {
  const reads = system({ 30: [20, "300"], 20: [10, "900"], 10: [0, "100"] });
  expect(ancestorsOf(30, reads)).toEqual([]);
});

test("a process that is not ours to open (its start is a word) is kept", () => {
  const reads = system({ 30: [20, "300"], 20: [10, "denied"], 10: [0, "100"] });
  expect(ancestorsOf(30, reads).map(({ pid }) => pid)).toEqual([20, 10]);
});

test("a cycle ends at its depth", () => {
  const reads = system({ 2: [1, "10"], 1: [2, "5"] });
  expect(ancestorsOf(2, reads).length).toBeLessThanOrEqual(32);
});
