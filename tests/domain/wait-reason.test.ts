import { describe, expect, test } from "bun:test";
import type { Capacity } from "../../src/domain/machine.ts";
import {
  admit,
  inLane,
  inOrder,
  LANES,
  laneOf,
  type Machine,
  type Pressure,
  type WaitingJob,
} from "../../src/domain/queue.ts";
import { waitReasons } from "../../src/domain/wait-reason.ts";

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

describe("why a job waits", () => {
  test("the lane holds as many jobs as it takes at once", () => {
    const running = [job(1, 4), job(2, 4), job(3, 4)];
    expect(waitReasons([job(4, 4)], running, machine("normal")).get(4)).toEqual({
      why: "at once",
      jobs: 3,
    });
  });

  test("the lane lacks memory, and by how much", () => {
    expect(waitReasons([job(2, 12)], [job(1, 10)], machine("normal")).get(2)).toEqual({
      why: "memory",
      gb: 2,
    });
  });

  test("the machine is short of memory, or out of it", () => {
    expect(waitReasons([job(2, 4)], [job(1, 4)], machine("warning")).get(2)).toEqual({
      why: "short of memory",
    });
    expect(waitReasons([job(2, 4)], [job(1, 4)], machine("critical")).get(2)).toEqual({
      why: "out of memory",
    });
  });

  test("only the first job a lane leaves is given a reason", () => {
    const reasons = waitReasons([job(2, 12), job(3, 4)], [job(1, 10)], machine("normal"));
    expect([...reasons.keys()]).toEqual([2]);
  });

  test("a job that starts at the next turn has none", () => {
    expect(waitReasons([job(2, 4)], [job(1, 4)], machine("normal")).size).toBe(0);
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
            const reasons = waitReasons(waiting, running, machine(pressure));
            const expected = LANES.flatMap((lane) => {
              const left = inOrder(inLane(waiting, lane)).find((one) => !starting.has(one.id));
              return left ? [left.id] : [];
            });
            expect([...reasons.keys()].sort()).toEqual(expected.sort());
          }
  });
});
