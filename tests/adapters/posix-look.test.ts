import { expect, test } from "bun:test";
import { posixLook } from "../../src/adapters/posix/look.ts";

const reads = (parents: Record<number, number | undefined>) => {
  let lists = 0;
  return {
    lists: () => lists,
    reads: {
      pids: () => {
        lists += 1;
        return Object.keys(parents).map(Number);
      },
      parentOf: (pid: number) => parents[pid],
      startOf: (pid: number) => `start ${pid}`,
      pathOf: (pid: number) => `program ${pid}`,
      cwdOf: (pid: number) => `folder ${pid}`,
      memoryOf: (pid: number) => pid * 10,
    },
  };
};

test("a look lists the processes with their parents, and leaves out one that has ended", () => {
  const { reads: machine } = reads({ 1: 0, 2: 1, 3: undefined });
  expect(posixLook(machine).processes()).toEqual([
    { pid: 1, parent: 0 },
    { pid: 2, parent: 1 },
  ]);
});

test("the machine is listed once for a look, however many times the look is asked", () => {
  const { reads: machine, lists } = reads({ 1: 0 });
  const look = posixLook(machine);
  look.processes();
  look.processes();
  expect(lists()).toBe(1);
  posixLook(machine).processes();
  expect(lists()).toBe(2);
});

test("the start, the program, the folder and the memory are read of the system when they are asked", () => {
  const look = posixLook(reads({ 7: 1 }).reads);
  expect([look.startOf(7), look.pathOf(7), look.cwdOf(7), look.memoryOf(7)]).toEqual([
    "start 7",
    "program 7",
    "folder 7",
    70,
  ]);
});
