import { expect, test } from "bun:test";
import { remembered } from "../../src/app/run-job.ts";

const job = { task: "t", session: 5, class: "tests", queuedAt: 1000 } as Parameters<
  typeof remembered
>[0];
const turn = { outcome: "started", id: 1, lane: "large", cost: 2, startedAt: 4000 } as Parameters<
  typeof remembered
>[1];

test("the row of a job that ended: its lane, its waits and its estimate come from its turn", () => {
  const result = { end: "exited", exitCode: 0, peak: 1.5 } as const;
  expect(remembered(job, turn, result, 9000)).toEqual({
    task: "t",
    session: 5,
    class: "tests",
    lane: "large",
    outcome: "passed",
    waited: 3000,
    ran: 5000,
    peak: 1.5,
    estimate: 2,
  });
});

test("a clock set back gives a wait and a run time of 0, never below", () => {
  const result = { end: "stopped", peak: 0 } as const;
  expect(remembered({ ...job, queuedAt: 9000 }, turn, result, 500)).toMatchObject({
    outcome: "stopped",
    waited: 0,
    ran: 0,
    peak: null,
  });
});

test("a job that ended before its first measure has no peak, not a peak of 0", () => {
  const result = { end: "exited", exitCode: 0, peak: 0 } as const;
  expect(remembered(job, turn, result, 9000).peak).toBeNull();
});
