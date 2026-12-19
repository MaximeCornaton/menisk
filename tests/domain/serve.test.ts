import { describe, expect, test } from "bun:test";
import type { Capacity } from "../../src/domain/machine.ts";
import {
  admit,
  inLane,
  inOrder,
  type Job,
  LANES,
  laneOf,
  type Machine,
  type Pressure,
  refusal,
  serve,
  type WaitingJob,
} from "../../src/domain/queue.ts";

const CAPACITY: Capacity = {
  large: { memory: 20, jobs: 3 },
  small: { memory: 1.2, jobs: 2, each: 0.5 },
  threads: 1,
  workers: 1,
};
const job = (id: number, cost: number, given: Partial<WaitingJob> = {}): WaitingJob => ({
  id,
  cost,
  lane: laneOf(cost, CAPACITY),
  session: id,
  priority: false,
  queuedAt: id,
  servedAt: null,
  ...given,
});
const machine = (pressure: Pressure): Machine => ({ capacity: CAPACITY, pressure });

const reasons = (waiting: WaitingJob[], running: Job[], pressure: Pressure) => {
  const { blocked } = serve(waiting, running, machine(pressure));
  return new Map([...blocked.values()].map(({ job, reason }) => [job.id, reason]));
};

describe("why a job waits", () => {
  test("the lane holds as many jobs as it takes at once", () => {
    const running = [job(1, 4), job(2, 4), job(3, 4)];
    expect(reasons([job(4, 4)], running, "normal").get(4)).toEqual({ why: "at once", jobs: 3 });
  });

  test("the lane lacks memory, and by how much: what it holds beside the job, less its budget", () => {
    expect(reasons([job(2, 12)], [job(1, 10)], "normal").get(2)).toEqual({ why: "memory", gb: 2 });
    // The jobs that start before it count as much as those that run: 10 + 4 + 8 = 22 of 20.
    expect(reasons([job(3, 4), job(4, 8)], [job(1, 10)], "normal").get(4)).toEqual({
      why: "memory",
      gb: 2,
    });
  });

  test("the machine is short of memory, or out of it", () => {
    expect(reasons([job(2, 4)], [job(1, 4)], "warning").get(2)).toEqual({ why: "short of memory" });
    expect(reasons([job(2, 4)], [job(1, 4)], "critical").get(2)).toEqual({ why: "out of memory" });
  });

  test("short of memory holds for two large jobs that run as for one", () => {
    expect(reasons([job(3, 4)], [job(1, 4), job(2, 4)], "warning").get(3)).toEqual({
      why: "short of memory",
    });
  });

  test("out of memory with nothing running: the second lane waits for the job that starts", () => {
    const waiting = [job(1, 4), job(2, 0.2)];
    const { starting, blocked } = serve(waiting, [], machine("critical"));
    expect(starting.map((one) => one.id)).toEqual([1]);
    expect(blocked.get("small")?.reason).toEqual({ why: "out of memory" });
    expect(blocked.has("large")).toBe(false);
  });

  test("only the first job a lane leaves is given a reason", () => {
    expect([...reasons([job(2, 12), job(3, 4)], [job(1, 10)], "normal").keys()]).toEqual([2]);
  });

  test("a job that starts at the next turn has none", () => {
    expect(reasons([job(2, 4)], [job(1, 4)], "normal").size).toBe(0);
  });

  test("refusal is the one rule: a job beside nothing in its lane always fits", () => {
    expect(refusal(job(1, 99), [], machine("normal"))).toBeUndefined();
    expect(refusal(job(1, 99), [job(2, 0.2)], machine("warning"))).toBeUndefined();
    expect(refusal(job(1, 4), [job(2, 4)], machine("critical"))).toEqual({ why: "out of memory" });
  });

  test("serves the oldest of the lanes first when the machine is out of memory", () => {
    const waiting = [job(1, 0.2), job(2, 4, { priority: true })];
    expect(serve(waiting, [], machine("critical")).starting.map((one) => one.id)).toEqual([2]);
  });

  test("names exactly the first job that admit leaves in each lane, whatever the situation", () => {
    const costs = [0.2, 0.5, 2, 4, 9, 12, 25];
    for (const pressure of ["normal", "warning", "critical"] as const)
      for (const running of [[], [job(100, 4)], [job(100, 9), job(101, 9)], [job(100, 25)]])
        for (const first of costs)
          for (const second of costs) {
            const waiting = [job(1, first), job(2, second), job(3, 4), job(4, 0.2)];
            const starting = new Set(
              admit(waiting, running, machine(pressure)).map((one) => one.id),
            );
            const expected = LANES.flatMap((lane) => {
              const left = inOrder(inLane(waiting, lane)).find((one) => !starting.has(one.id));
              return left ? [left.id] : [];
            });
            expect([...reasons(waiting, running, pressure).keys()].sort()).toEqual(expected.sort());
          }
  });
});
