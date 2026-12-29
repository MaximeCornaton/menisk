import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { system } from "../../src/adapters/system.ts";
import { stuckPrograms, watchStuckPrograms } from "../../src/app/stuck-programs.ts";
import { LONGEST_REPORT, LOOK_AGAIN } from "../../src/domain/stuck.ts";
import { BYTES_PER_GB } from "../../src/domain/units.ts";

/** GB of each program on its way out, by pid. */
let leaving: Record<number, number>;
let apps: Record<number, string>;
/** A clock that goes on only by a pause. */
let at: number;
/** What happens during a pause. */
let meanwhile: () => void;
const time = {
  now: () => ({ wall: at, awake: at, local: at }),
  pause: mock(async (ms: number) => {
    at += ms;
    meanwhile();
  }),
};

beforeEach(() => {
  leaving = {};
  apps = {};
  at = 0;
  meanwhile = () => {};
  time.pause.mockClear();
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
  expect(await stuckPrograms(time)).toBeUndefined();
  expect(time.pause).not.toHaveBeenCalled();
});

test("a large program whose crash is reported in the meantime is not told", async () => {
  leaving = { 1: 8 };
  meanwhile = () => {
    if (at >= 3 * LOOK_AGAIN) leaving = {};
  };
  expect(await stuckPrograms(time)).toBeUndefined();
  expect(at).toBe(3 * LOOK_AGAIN);
});

test("what begins to leave during the wait is not waited for: it cannot be stuck by its end", async () => {
  leaving = { 1: 8 };
  meanwhile = () => {
    leaving = { 2: 8 };
  };
  expect(await stuckPrograms(time)).toBeUndefined();
  expect(at).toBe(LOOK_AGAIN);
});

test("those that stay are waited for as long as a report may take, and no longer", async () => {
  leaving = { 1: 8 };
  expect((await stuckPrograms(time))?.programs).toBe(1);
  expect(at).toBe(LONGEST_REPORT);
});

test("a pause that ends early is made up, so that those that stay are still told", async () => {
  leaving = { 1: 8 };
  const early = { ...time, pause: async (ms: number) => time.pause(Math.ceil(ms / 2)) };
  expect((await stuckPrograms(early))?.programs).toBe(1);
  expect(at).toBe(LONGEST_REPORT);
});

test("a look that takes long does not end the wait before a look could see them stuck", async () => {
  leaving = { 1: 8 };
  meanwhile = () => {
    spyOn(system, "leaving").mockImplementation(() => {
      at += LONGEST_REPORT;
      return [1];
    });
    meanwhile = () => {};
  };
  expect((await stuckPrograms(time))?.programs).toBe(1);
});

test("the last pause is only what is left of the wait", async () => {
  leaving = { 1: 8 };
  const late = { ...time, pause: async (ms: number) => time.pause(ms + 1) };
  await stuckPrograms(late);
  const whole = Math.floor(LONGEST_REPORT / (LOOK_AGAIN + 1));
  expect(time.pause.mock.calls.at(-1)).toEqual([LONGEST_REPORT - whole * (LOOK_AGAIN + 1) + 1]);
});

test("those that stay are told with their memory, and each application once", async () => {
  leaving = { 1: 0.5, 2: 1, 3: 0.25, 4: 8 };
  apps = { 1: "Zed", 2: "Editor", 3: "Editor", 4: "Other" };
  meanwhile = () => {
    delete leaving[4];
  };
  expect(await stuckPrograms(time)).toEqual({
    programs: 3,
    used: 1.75,
    usedComplete: true,
    apps: ["Editor", "Zed"],
  });
});

test("no application is told to quit when that would leave some of them", async () => {
  leaving = { 1: 0.001, 2: 30 };
  apps = { 1: "Zed" };
  expect((await stuckPrograms(time))?.apps).toEqual([]);
});

test("a screen tells of each one only once it was seen for long enough", () => {
  leaving = { 1: 2 };
  const { look } = watchStuckPrograms(time);
  expect(look()).toBeUndefined();
  at = LONGEST_REPORT - 1;
  leaving = { 1: 2, 2: 4 };
  expect(look()).toBeUndefined();
  at = LONGEST_REPORT;
  expect(look()?.programs).toBe(1);
  at = 2 * LONGEST_REPORT;
  expect(look()?.programs).toBe(2);
  leaving = {};
  expect(look()).toBeUndefined();
});

test("a system that does not list its processes is one that tells of none", async () => {
  spyOn(system, "leaving").mockImplementation(() => {
    throw new NoAnswer("no list");
  });
  expect(await stuckPrograms(time)).toBeUndefined();
});
