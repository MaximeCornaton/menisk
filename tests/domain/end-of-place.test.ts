import { describe, expect, test } from "bun:test";
import {
  forwardedBefore,
  isAbandoned,
  isFree,
  isLeftBehind,
  isWatched,
  PATIENCE,
  type StopSteps,
  stepDue,
} from "../../src/domain/end-of-place.ts";

/** Far apart on purpose: a judgement that reads the wrong clock is off by years. */
const START = { wall: 1_800_000_000_000, awake: 100_000_000 };
/** Started at `START` with a limit of one minute. */
const JOB = { startedAt: START.wall, startedAwake: START.awake, timeout: 1 };
/** `ms` after the start of the job, on both clocks: the machine stayed awake. */
const afterStart = (ms: number) => ({ wall: START.wall + ms, awake: START.awake + ms });
/** `ms` after the start of the job by the calendar, while the machine slept all along but `awakeMs` of it. */
const slept = (ms: number, awakeMs: number) => ({
  wall: START.wall + ms,
  awake: START.awake + awakeMs,
});
const BOTH = { wrapper: true, command: true, contained: false };
const WRAPPER = { wrapper: true, command: false, contained: false };
const COMMAND = { wrapper: false, command: true, contained: false };
const NONE = { wrapper: false, command: false, contained: false };
const DAYS = 10 * 24 * 3_600_000;
/** A stop asked at the start of the job, and the same forced at once: over after its last wait. */
const ASKED = { asked: afterStart(0), forced: null };
const FORCED = { asked: afterStart(0), forced: afterStart(0) };
const HELD = { wrapper: false, command: false, contained: true, members: true };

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
    expect([
      isLeftBehind(JOB, alive, afterStart(now)),
      isFree(JOB, alive, afterStart(now)),
    ]).toEqual([leftBehind, free]);
  });

  test("a job that waits has no limit yet", () => {
    const waiting = { startedAt: null, startedAwake: null, timeout: 1 };
    expect([
      isFree(waiting, WRAPPER, afterStart(DAYS)),
      isFree(waiting, NONE, afterStart(0)),
    ]).toEqual([false, true]);
  });

  test("a machine that slept past the limit has not run long enough: the awake time decides", () => {
    const now = slept(DAYS, 59_999);
    expect([
      isLeftBehind(JOB, COMMAND, now),
      isFree(JOB, COMMAND, now),
      isAbandoned(JOB, HELD, now),
    ]).toEqual([false, false, false]);
  });

  test("a machine that was awake the whole limit has run long enough, as the calendar would say", () => {
    const now = slept(DAYS, 90_000);
    expect([
      isLeftBehind(JOB, COMMAND, now),
      isFree(JOB, COMMAND, now),
      isAbandoned(JOB, HELD, now),
    ]).toEqual([true, true, true]);
  });
});

describe("a job that an older menisk started has no awake stamp: the calendar decides, as it did", () => {
  const UNKNOWN = { startedAt: START.wall, startedAwake: null, timeout: 1 };

  test.each([
    ["is not left behind", () => isLeftBehind(UNKNOWN, COMMAND, afterStart(59_999)), false],
    ["is left behind at its limit", () => isLeftBehind(UNKNOWN, COMMAND, afterStart(60_000)), true],
    [
      "keeps its place before the last wait ends",
      () => isFree(UNKNOWN, COMMAND, afterStart(89_999)),
      false,
    ],
    [
      "has its place freed when the last wait has ended",
      () => isFree(UNKNOWN, COMMAND, afterStart(90_000)),
      true,
    ],
    [
      "has its container kept before the last wait ends",
      () => isAbandoned(UNKNOWN, HELD, afterStart(89_999)),
      false,
    ],
    [
      "has its container stopped when the last wait has ended",
      () => isAbandoned(UNKNOWN, HELD, afterStart(90_000)),
      true,
    ],
  ])("%s", (_, judged, expected) => {
    expect(judged()).toBe(expected);
  });

  test("whatever the awake time of the reader says", () => {
    const now = { wall: START.wall + 59_999, awake: START.awake + DAYS };
    expect(isLeftBehind(UNKNOWN, COMMAND, now)).toBe(false);
  });

  test("and one with a wrapper that lives keeps its place", () => {
    expect(isFree(UNKNOWN, WRAPPER, afterStart(DAYS))).toBe(false);
  });
});

describe("a reader with no awake time reads the calendar, as a job that has no awake stamp does", () => {
  const BLIND = (ms: number) => ({ wall: START.wall + ms, awake: null });
  test.each([
    ["before the limit", 59_999, false],
    ["at the limit", 60_000, true],
  ])("%s", (_, ms, leftBehind) => {
    expect(isLeftBehind(JOB, COMMAND, BLIND(ms))).toBe(leftBehind);
  });

  test("and so does a reader whose awake time is below the stamp: the machine started again", () => {
    const rebooted = { wall: START.wall + 60_000, awake: 1_000 };
    expect(isLeftBehind(JOB, COMMAND, rebooted)).toBe(true);
    expect(isLeftBehind(JOB, COMMAND, { wall: START.wall + 59_999, awake: 1_000 })).toBe(false);
  });
});

describe("the end of a place with a container", () => {
  const NOBODY = { wrapper: false, command: false, contained: true };
  const ONE = (members: boolean) => ({ ...NOBODY, members });

  test.each([
    // Its members, milliseconds since the start, whether its place is free.
    ["members, before the limit", ONE(true), 59_999, false],
    ["members, at the limit", ONE(true), 60_000, false],
    ["members, when the last wait has ended", ONE(true), 90_000, true],
    ["members, long after", ONE(true), DAYS, true],
    ["no member, at once", ONE(false), 1, true],
  ])("%s", (_, alive, now, free) => {
    expect(isFree(JOB, alive, afterStart(now))).toBe(free);
  });

  test("is never left behind, however long: nobody stops it from here", () => {
    for (const members of [true, false]) {
      expect(isLeftBehind(JOB, { ...NOBODY, members }, afterStart(DAYS))).toBe(false);
    }
  });

  test("a guard that lives holds its place, as a wrapper does", () => {
    expect(isFree(JOB, { ...NOBODY, command: true, members: false }, afterStart(1))).toBe(false);
    expect(isFree(JOB, { ...NOBODY, wrapper: true, members: false }, afterStart(DAYS))).toBe(false);
  });
});

describe("a container that nobody watches", () => {
  test.each([
    ["before its limit", HELD, 59_999, false],
    ["at its limit", HELD, 60_000, false],
    ["when the last wait has ended", HELD, 90_000, true],
    ["without members", { ...HELD, members: false }, DAYS, false],
    ["with a wrapper", { ...HELD, wrapper: true }, DAYS, false],
    ["with a guard that is not overdue", { ...HELD, command: true }, 90_000, false],
    ["with an overdue guard", { ...HELD, command: true }, DAYS, true],
    ["without a container and no stop", NONE, DAYS, false],
    ["before its limit, once a stop was asked", { ...HELD, stop: ASKED }, 1, true],
    ["before its limit, once that stop is over", { ...HELD, stop: FORCED }, DAYS, true],
    [
      "without a container, its command alive, once a stop was asked",
      { ...HELD, contained: false, command: true, stop: ASKED },
      1,
      true,
    ],
  ])("is stopped by the sweep: %s", (_name, alive, now, abandoned) => {
    expect(isAbandoned(JOB, alive, afterStart(now))).toBe(abandoned);
  });

  test("a command whose stop was asked is not left behind: the steps of the sweep go on with it", () => {
    expect(isLeftBehind(JOB, { ...COMMAND, stop: ASKED, members: true }, afterStart(DAYS))).toBe(
      false,
    );
  });
});

describe("the stop of a container that nobody watches", () => {
  const GRACE = 10;
  const asked = afterStart(0);

  test.each([
    ["TERM when it was not begun", undefined, 0, "term"],
    ["nothing before the grace has passed", { asked, forced: null }, GRACE - 1, undefined],
    ["KILL once it has", { asked, forced: null }, GRACE, "kill"],
    [
      "KILL again to what a later look finds",
      { asked, forced: afterStart(GRACE) },
      GRACE + 1,
      "kill",
    ],
  ] as const)("its due step is %s", (_, stop, now, step) => {
    expect(stepDue(stop, afterStart(now), GRACE)).toBe(step);
  });

  /** A job far from its limit of four hours: only its stop can give its place back. */
  const LONG = { ...JOB, timeout: 240 };
  /** Whether such a job, with something held, has its place freed `now` with this stop. */
  const freed = (stop: StopSteps, now: { wall: number; awake: number }, unread = false) =>
    isFree(LONG, { ...HELD, stop, unread }, now);

  test("is counted awake: a sleep of the machine is no part of the grace nor of the last wait", () => {
    expect(stepDue({ asked, forced: null }, slept(DAYS, GRACE - 1), GRACE)).toBeUndefined();
    expect(freed({ asked, forced: asked }, slept(DAYS, PATIENCE.lastWait - 1))).toBe(false);
  });

  test.each([
    ["until it is forced, however long nobody swept", null, DAYS, false],
    ["for the last wait after the force", asked, PATIENCE.lastWait - 1, false],
    ["and no longer, before its limit too", asked, PATIENCE.lastWait, true],
  ])("holds its place %s", (_, forced, now, free) => {
    expect(freed({ asked, forced }, afterStart(now))).toBe(free);
  });

  test.each([
    ["for the grace and the last wait from the ask", PATIENCE.grace + PATIENCE.lastWait - 1, false],
    ["and no longer: it is never forced", PATIENCE.grace + PATIENCE.lastWait, true],
  ])("that cannot be read holds its place %s", (_, now, free) => {
    expect(freed({ asked, forced: null }, afterStart(now), true)).toBe(free);
  });

  test("gives its place back at once when a look finds nothing", () => {
    expect(isFree(JOB, { ...HELD, members: false, stop: ASKED }, afterStart(1))).toBe(true);
  });
});

test("a TERM is not given before the stop, since the stop gives it", () => {
  expect(forwardedBefore("SIGTERM")).toBeUndefined();
});

test.each(["SIGINT", "SIGHUP"] as const)("%s is given before the stop", (signal) => {
  expect(forwardedBefore(signal)).toBe(signal);
});

describe("who watches a job", () => {
  const GUARDED = { wrapper: false, command: true, contained: true, members: true };
  /** How long after a stop was asked, or after the limit, a guard is overdue. */
  const LATE = PATIENCE.grace + PATIENCE.lastWait;
  const LIMIT = 60_000;
  test.each([
    ["its wrapper, however long", { ...GUARDED, wrapper: true }, DAYS, true],
    ["no guard once it ended", { ...GUARDED, command: false }, 1, false],
    ["its guard, just before it is late on its limit", GUARDED, LIMIT + LATE - 1, true],
    ["no guard that is late on its limit", GUARDED, LIMIT + LATE, false],
    ["its guard, just before it is late on a stop", { ...GUARDED, stop: ASKED }, LATE - 1, true],
    ["no guard that is late on a stop, its limit far", { ...GUARDED, stop: ASKED }, LATE, false],
    [
      "no guard late on its limit, though a stop was only just asked",
      { ...GUARDED, stop: { asked: afterStart(LIMIT + LATE), forced: null } },
      LIMIT + LATE + 1,
      false,
    ],
    ["no command at a terminal by itself", { ...GUARDED, contained: false }, 1, false],
  ])("%s", (_, alive, ms, watched) => {
    expect(isWatched(JOB, alive, afterStart(ms))).toBe(watched);
  });

  test("a guard that lives holds the place until a stop of the job is over", () => {
    const over = { ...GUARDED, members: false };
    expect([
      isFree(JOB, over, afterStart(DAYS)),
      isFree(JOB, { ...over, stop: ASKED }, afterStart(DAYS)),
      isFree(JOB, { ...over, stop: FORCED }, afterStart(DAYS)),
    ]).toEqual([false, false, true]);
  });
});
