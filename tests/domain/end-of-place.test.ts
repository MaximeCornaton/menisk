import { describe, expect, test } from "bun:test";
import { isFree, isLeftBehind } from "../../src/domain/end-of-place.ts";

/** Started at 0 with a limit of one minute. */
const JOB = { startedAt: 0, timeout: 1 };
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
    const waiting = { startedAt: null, timeout: 1 };
    expect([isFree(waiting, WRAPPER, DAYS), isFree(waiting, NONE, 0)]).toEqual([false, true]);
  });
});
