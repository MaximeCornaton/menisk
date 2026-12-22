import { expect, test } from "bun:test";
import { remembered } from "../../src/app/run-job.ts";
import { ORIGIN, readingAt, spanOf } from "../support.ts";

/** Each clock has its own values: a row that takes one clock's number for another's cannot pass. */
const job = {
  task: "t",
  session: 5,
  class: "tests",
  queuedAt: ORIGIN.wall + 1000,
  queuedAwake: ORIGIN.awake + 100,
} satisfies Parameters<typeof remembered>[0];
const turn = {
  lane: "large",
  cost: 2,
  started: { wall: ORIGIN.wall + 4000, awake: ORIGIN.awake + 400, local: ORIGIN.local },
} satisfies Parameters<typeof remembered>[1];
const endedAfter = (wall: number, awake: number | null) => ({
  wall: ORIGIN.wall + wall,
  awake: awake === null ? null : ORIGIN.awake + awake,
  local: ORIGIN.local,
});

test("the row of a job that ended: its lane, its waits and its estimate come from its turn, each as both clocks tell it", () => {
  const result = { end: "exited", exitCode: 0, peak: 1.5 } as const;
  expect(remembered(job, turn, result, endedAfter(9000, 900))).toEqual({
    task: "t",
    session: 5,
    class: "tests",
    lane: "large",
    outcome: "passed",
    waited: spanOf(3000, 300),
    ran: spanOf(5000, 500),
    peak: 1.5,
    estimate: 2,
  });
});

test("a row written where the awake clock is not read has no awake time, never the calendar under its name", () => {
  const result = { end: "exited", exitCode: 0, peak: 1.5 } as const;
  const blind = { ...turn, started: { ...turn.started, awake: null } };
  expect(
    remembered({ ...job, queuedAwake: null }, blind, result, endedAfter(9000, null)),
  ).toMatchObject({
    waited: spanOf(3000, null),
    ran: spanOf(5000, null),
  });
});

test("a clock set back gives a wait and a run time of 0 on the calendar, and none on the awake clock, never below", () => {
  const result = { end: "stopped", peak: 0 } as const;
  expect(
    remembered(
      { ...job, queuedAt: ORIGIN.wall + 9000, queuedAwake: ORIGIN.awake + 9000 },
      turn,
      result,
      endedAfter(500, 300),
    ),
  ).toMatchObject({
    outcome: "stopped",
    waited: spanOf(0, null),
    ran: spanOf(0, null),
    peak: null,
  });
});

test("a job that ended before its first measure has no peak, not a peak of 0", () => {
  const result = { end: "exited", exitCode: 0, peak: 0 } as const;
  expect(remembered(job, turn, result, readingAt(9000)).peak).toBeNull();
});
