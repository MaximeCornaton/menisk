import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { system } from "../../src/adapters/system.ts";
import { stuckPrograms, watchStuckPrograms } from "../../src/app/stuck-programs.ts";
import { BYTES_PER_GB } from "../../src/domain/units.ts";

/** GB of each program on its way out, by pid. */
let leaving: Record<number, number>;
let apps: Record<number, string>;

beforeEach(() => {
  leaving = {};
  apps = {};
  spyOn(system, "leaving").mockImplementation(() => Object.keys(leaving).map(Number));
  spyOn(system, "startOf").mockImplementation((pid) => `start of ${pid}`);
  spyOn(system, "memoryOf").mockImplementation((pid) => {
    const gb = leaving[pid];
    return gb === undefined ? { kind: "ended" } : { kind: "told", bytes: gb * BYTES_PER_GB };
  });
  spyOn(system, "appOf").mockImplementation((pid) => apps[pid]);
});
afterEach(() => mock.restore());

test("nothing is waited for when nothing worth a word is on its way out", async () => {
  leaving = { 1: 0.5, 2: 0.4 };
  const pause = mock(async () => {});
  expect(await stuckPrograms(pause)).toBeUndefined();
  expect(pause).not.toHaveBeenCalled();
});

test("a large program that only takes a moment to leave is not told", async () => {
  leaving = { 1: 8 };
  const left = async () => {
    leaving = {};
  };
  expect(await stuckPrograms(left)).toBeUndefined();
});

test("those that stay are told with their memory, and each application once", async () => {
  leaving = { 1: 0.5, 2: 1, 3: 0.25, 4: 8 };
  apps = { 1: "Zed", 2: "Editor", 3: "Editor" };
  const oneLeft = async () => {
    delete leaving[4];
  };
  expect(await stuckPrograms(oneLeft)).toEqual({
    programs: 3,
    memory: { gb: 1.75, complete: true },
    apps: ["Editor", "Zed"],
  });
});

test("a screen judges each look with the one before", () => {
  leaving = { 1: 2 };
  const look = watchStuckPrograms();
  leaving = { 1: 2, 2: 4 };
  expect(look()?.programs).toBe(1);
  expect(look()?.programs).toBe(2);
  leaving = {};
  expect(look()).toBeUndefined();
});

test("a system that does not list its processes is one that tells of none", async () => {
  spyOn(system, "leaving").mockImplementation(() => {
    throw new NoAnswer("no list");
  });
  expect(await stuckPrograms()).toBeUndefined();
});
