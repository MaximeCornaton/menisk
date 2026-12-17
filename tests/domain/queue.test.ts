import { describe, expect, test } from "bun:test";
import {
  admit,
  budgetOf,
  inOrder,
  type Job,
  laneOf,
  type Machine,
  type Pressure,
  type WaitingJob,
} from "../../src/domain/queue.ts";

/** A job for a test: only what the test is about is written in it. */
const job = (id: number, given: Partial<WaitingJob> = {}): WaitingJob => ({
  id,
  cost: 4,
  session: id,
  priority: false,
  queuedAt: id,
  servedAt: null,
  ...given,
});
const small = (id: number, given: Partial<WaitingJob> = {}) => job(id, { cost: 1, ...given });

const ids = (jobs: readonly Job[]) => jobs.map((one) => one.id);
const MACHINE: Machine = { memory: 16, pressure: "normal" };
const admitted = (waiting: WaitingJob[], running: Job[], machine = MACHINE) =>
  admit(waiting, running, machine)?.id;

describe("inOrder", () => {
  test("the oldest first", () => {
    expect(ids(inOrder([job(3), job(1), job(2)]))).toEqual([1, 2, 3]);
  });

  test("a session's second job comes after the first one of every other", () => {
    const waiting = [
      job(1, { session: 100 }),
      job(2, { session: 100 }),
      job(3, { session: 100 }),
      job(4, { session: 200 }),
      job(5, { session: 200 }),
      job(6, { session: 300 }),
    ];
    expect(ids(inOrder(waiting))).toEqual([1, 4, 6, 2, 5, 3]);
  });

  test("the session served longest ago first, one never served since its job arrived", () => {
    const waiting = [
      job(1, { session: 100, servedAt: 50 }),
      job(2, { session: 200, servedAt: 10 }),
      job(3, { session: 300, queuedAt: 60 }),
      job(4, { session: 400, queuedAt: 30 }),
    ];
    expect(ids(inOrder(waiting))).toEqual([2, 4, 1, 3]);
  });

  test("the turn counts before the last service", () => {
    const waiting = [
      job(1, { session: 100 }),
      job(2, { session: 100 }),
      job(3, { session: 200, servedAt: 50 }),
    ];
    expect(ids(inOrder(waiting))).toEqual([1, 3, 2]);
  });

  test("priority jobs before all, in turns between themselves", () => {
    const waiting = [
      job(1, { session: 100 }),
      job(2, { session: 200, priority: true, servedAt: 99 }),
      job(3, { session: 200, priority: true, servedAt: 99 }),
      job(4, { session: 300, priority: true, servedAt: 99 }),
    ];
    expect(ids(inOrder(waiting))).toEqual([2, 4, 3, 1]);
  });

  test("does not change the list it is given", () => {
    const waiting = [job(2), job(1)];
    inOrder(waiting);
    expect(ids(waiting)).toEqual([2, 1]);
  });
});

test("the lane follows from the memory a job needs", () => {
  expect([0, 1.5, 1.6, 40].map(laneOf)).toEqual(["small", "small", "large", "large"]);
});

describe("admit", () => {
  test("the system keeps 6 GB", () => {
    expect(budgetOf(MACHINE)).toBe(10);
  });

  test("nothing waits, nothing starts", () => {
    expect(admitted([], [])).toBeUndefined();
  });

  test("large jobs share the budget, to the last GB", () => {
    expect(admitted([job(2)], [job(1)])).toBe(2);
    expect(admitted([job(2, { cost: 6 })], [job(1)])).toBe(2);
    expect(admitted([job(2, { cost: 6.1 })], [job(1)])).toBeUndefined();
    expect(admitted([job(3)], [job(1), job(2)])).toBeUndefined();
  });

  test("a job larger than the budget runs, alone among the large ones", () => {
    const huge = job(2, { cost: 40 });
    expect(admitted([huge], [])).toBe(2);
    expect(admitted([huge], [job(1, { cost: 2 })])).toBeUndefined();
    expect(admitted([job(3, { cost: 2 })], [huge])).toBeUndefined();
  });

  test("a job runs alone on a machine smaller than what the system keeps", () => {
    expect(admitted([job(1)], [], { memory: 4, pressure: "normal" })).toBe(1);
  });

  test("the head of a lane is never overtaken, even by a job that fits", () => {
    expect(admitted([job(2, { cost: 9 }), job(3, { cost: 2 })], [job(1)])).toBeUndefined();
  });

  test("the head is the one of the order, not the oldest", () => {
    expect(admitted([job(1, { servedAt: 50 }), job(2)], [])).toBe(2);
  });

  test("two small jobs at once", () => {
    expect(admitted([small(2)], [small(1)])).toBe(2);
    expect(admitted([small(3)], [small(1), small(2)])).toBeUndefined();
  });

  test("the lanes do not wait for each other", () => {
    expect(admitted([small(3)], [job(1, { cost: 40 })])).toBe(3);
    expect(admitted([job(2, { cost: 9 }), small(3)], [job(1)])).toBe(3);
    expect(admitted([job(4), small(3)], [small(1), small(2)])).toBe(4);
  });

  test("short of memory, large jobs run one at a time and small ones go on", () => {
    const warned: Machine = { memory: 16, pressure: "warning" };
    expect(admitted([job(2)], [job(1)], warned)).toBeUndefined();
    expect(admitted([job(2)], [small(1)], warned)).toBe(2);
    expect(admitted([small(2)], [job(1)], warned)).toBe(2);
  });

  test("out of memory, a job starts only when none runs", () => {
    const full: Machine = { memory: 16, pressure: "critical" };
    expect(admitted([small(2)], [job(1)], full)).toBeUndefined();
    expect(admitted([job(2)], [small(1)], full)).toBeUndefined();
    expect(admitted([job(1)], [], full)).toBe(1);
  });

  test("the only place left goes to the priority job, then to the oldest", () => {
    const full: Machine = { memory: 16, pressure: "critical" };
    expect(admitted([job(1), small(2)], [], full)).toBe(1);
    expect(admitted([job(2), small(1)], [], full)).toBe(1);
    expect(admitted([job(2, { priority: true }), small(1)], [], full)).toBe(2);
  });
});

describe("nobody waits for ever", () => {
  const END = 1000;
  const RUNS_FOR = 2;
  const OTHERS = 10;
  const SERVED_BEFORE = 1;

  type Arrived = Omit<WaitingJob, "servedAt">;

  /**
   * How many turns the last of these jobs waits, on a machine that never catches up: others wait
   * in both lanes already, and each job that starts is replaced at once by one of a new session.
   */
  function turnsOf(jobs: Partial<WaitingJob>[], pressure: Pressure): number {
    let waiting: Arrived[] = [];
    let running: (Job & { ends: number })[] = [];
    const served = new Map([
      [`small ${SERVED_BEFORE}`, 0],
      [`large ${SERVED_BEFORE}`, 0],
    ]);
    const known = (one: Arrived) => ({
      ...one,
      servedAt: served.get(`${laneOf(one.cost)} ${one.session}`) ?? null,
    });
    let id = 0;
    const arrive = (turn: number, given: Partial<WaitingJob>) => {
      id += 1;
      waiting.push(job(id, { session: 1000 + id, queuedAt: turn, ...given }));
      return id;
    };
    for (let n = 0; n < OTHERS; n++) {
      arrive(-1, { cost: 1 });
      arrive(-1, { cost: 4 });
    }
    const last = jobs.map((one) => arrive(0, one)).at(-1);
    for (let turn = 1; turn < END; turn++) {
      running = running.filter((one) => one.ends > turn);
      for (;;) {
        const next = admit(waiting.map(known), running, { memory: 16, pressure });
        if (!next) break;
        if (next.id === last) return turn;
        served.set(`${laneOf(next.cost)} ${next.session}`, turn);
        running.push({ ...next, ends: turn + RUNS_FOR });
        waiting = waiting.filter((one) => one.id !== next.id);
        arrive(turn, { cost: next.cost });
      }
    }
    return END;
  }

  const small = { cost: 1 };
  const large = { cost: 4 };
  const before = { session: SERVED_BEFORE };
  describe.each(["normal", "warning", "critical"] as const)("memory pressure %s", (pressure) => {
    test.each([
      ["a small job", [small]],
      ["a large job", [large]],
      ["a job larger than the budget", [{ cost: 40 }]],
      ["a small job of a session served before", [{ ...small, ...before }]],
      ["a large job of a session served before", [{ ...large, ...before }]],
      ["the third large job of a session", Array(3).fill({ ...large, ...before })],
    ])("%s starts", (_, jobs) => {
      // At worst one job at a time, and for each job of the session one round of all the others.
      expect(turnsOf(jobs, pressure)).toBeLessThan((jobs.length + 1) * 2 * (OTHERS + 1) * RUNS_FOR);
    });
  });
});
