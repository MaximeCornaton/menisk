import { describe, expect, test } from "bun:test";
import {
  forwardedBefore,
  isAbandoned,
  isFree,
  isLeftBehind,
} from "../../src/domain/end-of-place.ts";

/** Started at 0 with a limit of one minute, on both clocks. */
const JOB = { startedAt: 0, startedAwake: 0, timeout: 1 };
const BOTH = { wrapper: true, command: true };
const WRAPPER = { wrapper: true, command: false };
const COMMAND = { wrapper: false, command: true };
const NONE = { wrapper: false, command: false };
const DAYS = 10 * 24 * 3_600_000;

describe("the end of a place", () => {
  test.each([
    // Who lives, milliseconds since the start, whether the command is left behind, whether its place is free.
    ["both, long after the limit (the machine may have slept)", BOTH, DAYS, false, false],
    ["the wrapper, long after the limit", WRAPPER, DAYS, false, false],
    ["the command, before the limit", COMMAND, 59_999, false, false],
    ["the command, at the limit", COMMAND, 60_000, true, false],
    ["the command, just before the last wait ends", COMMAND, 89_999, true, false],
    ["the command, when the last wait has ended", COMMAND, 90_000, true, true],
    ["none", NONE, 1, false, true],
  ])("%s", (_, alive, now, leftBehind, free) => {
    expect([isLeftBehind(JOB, alive, now), isFree(JOB, alive, now)]).toEqual([leftBehind, free]);
  });

  test("a job that waits has no limit yet", () => {
    const waiting = { startedAt: null, startedAwake: null, timeout: 1 };
    expect([isFree(waiting, WRAPPER, DAYS), isFree(waiting, NONE, 0)]).toEqual([false, true]);
  });
});

describe("a job that an older menisk started has no awake stamp", () => {
  // In doubt the place is freed: the one rule of `hasLasted`, read by every judgement of a sweep, whatever the time.
  const UNKNOWN = { startedAt: 0, startedAwake: null, timeout: 1 };
  const HELD = { wrapper: false, command: false, members: true };

  test.each([
    ["is left behind", () => isLeftBehind(UNKNOWN, { ...COMMAND }, 1)],
    ["has its place freed", () => isFree(UNKNOWN, COMMAND, 1)],
    ["has its container stopped", () => isAbandoned(UNKNOWN, HELD, 1)],
  ])("%s at once", (_, judged) => {
    expect(judged()).toBe(true);
  });

  test("but one with a wrapper that lives keeps its place", () => {
    expect(isFree(UNKNOWN, WRAPPER, DAYS)).toBe(false);
  });
});

describe("the end of a place with a container", () => {
  const NOBODY = { wrapper: false, command: false };
  const ONE = (members: boolean) => ({ ...NOBODY, members });

  test.each([
    // Its members, milliseconds since the start, whether its place is free.
    ["members, before the limit", ONE(true), 59_999, false],
    ["members, at the limit", ONE(true), 60_000, false],
    ["members, when the last wait has ended", ONE(true), 90_000, true],
    ["members, long after", ONE(true), DAYS, true],
    ["no member, at once", ONE(false), 1, true],
  ])("%s", (_, alive, now, free) => {
    expect(isFree(JOB, alive, now)).toBe(free);
  });

  test("is never left behind, however long: nobody stops it from here", () => {
    for (const members of [true, false]) {
      expect(isLeftBehind(JOB, { ...NOBODY, members }, DAYS)).toBe(false);
    }
  });

  test("a guard that lives holds its place, as a wrapper does", () => {
    expect(isFree(JOB, { wrapper: false, command: true, members: false }, 1)).toBe(false);
    expect(isFree(JOB, { wrapper: true, command: false, members: false }, DAYS)).toBe(false);
  });
});

describe("a container that nobody watches", () => {
  const HELD = { wrapper: false, command: false, members: true };
  test.each([
    ["before its limit", HELD, 59_999, false],
    ["at its limit", HELD, 60_000, false],
    ["when the last wait has ended", HELD, 90_000, true],
    ["without members", { ...HELD, members: false }, DAYS, false],
    ["with a wrapper", { ...HELD, wrapper: true }, DAYS, false],
    ["with a guard", { ...HELD, command: true }, DAYS, false],
    ["without a container", { wrapper: false, command: false }, DAYS, false],
  ])("is stopped by the sweep: %s", (_name, alive, now, abandoned) => {
    expect(isAbandoned(JOB, alive, now)).toBe(abandoned);
  });
});

test("a TERM is not given before the stop, since the stop gives it", () => {
  expect(forwardedBefore("SIGTERM")).toBeUndefined();
});

test.each(["SIGINT", "SIGHUP"] as const)("%s is given before the stop", (signal) => {
  expect(forwardedBefore(signal)).toBe(signal);
});
