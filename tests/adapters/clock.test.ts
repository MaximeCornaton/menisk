import { expect, test } from "bun:test";
import { clockOf } from "../../src/adapters/clock.ts";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { within } from "../../src/adapters/within.ts";
import { HOUR } from "../../src/domain/units.ts";
import { testClock } from "../support.ts";

/** Long enough for the timer of a `within` of `TICK` to fire several times. */
const SEVERAL_TICKS = 150;
const TICK = 30;
const NEVER = new Promise<never>(() => {});

test("a reading says the calendar, the awake time and the time of this process, each from its own clock", () => {
  const clock = clockOf(
    () => 7,
    () => 100,
    () => 33,
  );
  expect(clock.now()).toEqual({ wall: 100, awake: 7, local: 33 });
  expect(clock.unread).toBeUndefined();
});

test("an awake clock that cannot be read leaves the awake part empty, says why once, and fails nothing", () => {
  let wall = 100;
  const clock = clockOf(
    () => {
      throw new NoAnswer("no awake clock here");
    },
    () => wall,
    () => 33,
  );
  expect(clock.now()).toEqual({ wall: 100, awake: null, local: 33 });
  expect(clock.unread).toBe("no awake clock here");
  wall = 250;
  expect(clock.now()).toEqual({ wall: 250, awake: null, local: 33 });
});

test("a clock that fails is read as failed for the rest of the process, even when it answers again", () => {
  let answers = [7, null, 9];
  const clock = clockOf(
    () => {
      const next = answers.shift();
      if (next === null || next === undefined) throw new NoAnswer("one failure");
      return next;
    },
    () => 100,
    () => 33,
  );
  expect(clock.now().awake).toBe(7);
  expect(clock.now().awake).toBeNull();
  answers = [9];
  expect(clock.now().awake).toBeNull();
  expect(clock.unread).toBe("one failure");
});

test("an error that is not an answer lacking is not hidden", () => {
  const clock = clockOf(() => {
    throw new Error("a bug");
  });
  expect(() => clock.now()).toThrow("a bug");
});

test("a limit is armed again after a sleep: only the awake time ends it", async () => {
  const machine = testClock();
  const state = { over: false };
  const watching = within(TICK, NEVER, machine).then(() => {
    state.over = true;
  });
  machine.sleep(10 * TICK);
  await Bun.sleep(SEVERAL_TICKS);
  expect(state.over).toBe(false);
  machine.run(TICK);
  await watching;
  expect(state.over).toBe(true);
});

test("a limit under a lost awake clock ends at its own time, whatever the calendar does", async () => {
  const machine = testClock();
  const state = { over: false };
  const watching = within(TICK, NEVER, machine).then(() => {
    state.over = true;
  });
  machine.lose();
  machine.setCalendar(HOUR);
  await Bun.sleep(SEVERAL_TICKS);
  expect(state.over).toBe(false);
  machine.setCalendar(-2 * HOUR);
  machine.run(TICK);
  await watching;
  expect(state.over).toBe(true);
});

test("what ends before its limit is given", async () => {
  expect(await within(60_000, Promise.resolve("done"), testClock())).toBe("done");
});
