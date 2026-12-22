import { expect, test } from "bun:test";
import { remembered } from "../../src/app/run-job.ts";
import { bothAt } from "../support.ts";

const job = {
  task: "t",
  session: 5,
  class: "tests",
  queuedAt: 1000,
  queuedAwake: 100,
} satisfies Parameters<typeof remembered>[0];
const turn = { lane: "large", cost: 2, started: { wall: 4000, awake: 400 } } satisfies Parameters<
  typeof remembered
>[1];

test("the row of a job that ended: its lane, its waits and its estimate come from its turn, each as both clocks tell it", () => {
  const result = { end: "exited", exitCode: 0, peak: 1.5 } as const;
  expect(remembered(job, turn, result, { wall: 9000, awake: 900 })).toEqual({
    task: "t",
    session: 5,
    class: "tests",
    lane: "large",
    outcome: "passed",
    waited: { wall: 3000, awake: 300 },
    ran: { wall: 5000, awake: 500 },
    peak: 1.5,
    estimate: 2,
  });
});

test("a clock set back gives a wait and a run time of 0, never below", () => {
  const result = { end: "stopped", peak: 0 } as const;
  expect(
    remembered({ ...job, queuedAt: 9000, queuedAwake: 9000 }, turn, result, {
      wall: 500,
      awake: 300,
    }),
  ).toMatchObject({
    outcome: "stopped",
    waited: bothAt(0),
    ran: bothAt(0),
    peak: null,
  });
});

test("a job that ended before its first measure has no peak, not a peak of 0", () => {
  const result = { end: "exited", exitCode: 0, peak: 0 } as const;
  expect(remembered(job, turn, result, bothAt(9000)).peak).toBeNull();
});
