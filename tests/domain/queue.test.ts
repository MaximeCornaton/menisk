import { describe, expect, test } from "bun:test";
import { type Capacity, capacityOf, type Hardware } from "../../src/domain/machine.ts";
import {
  admit,
  inOrder,
  type Job,
  laneOf,
  type Machine,
  type Pressure,
  type WaitingJob,
} from "../../src/domain/queue.ts";

/** The one of no Mac: a limit written in the code instead of asked to the machine fails here. */
const CAPACITY: Capacity = {
  large: { memory: 20, jobs: 4 },
  small: { memory: 1.2, jobs: 3, each: 0.5 },
  threads: 1,
  workers: 1,
};

/** A job for a test: only what the test is about is written in it. */
const jobOn =
  (capacity: Capacity) =>
  (id: number, given: Partial<Omit<WaitingJob, "lane">> = {}): WaitingJob => {
    const cost = given.cost ?? 4;
    return {
      id,
      cost,
      lane: laneOf(cost, capacity),
      session: id,
      priority: false,
      queuedAt: id,
      servedAt: null,
      ...given,
    };
  };
const job = jobOn(CAPACITY);
const small = (id: number, given: Partial<WaitingJob> = {}) => job(id, { cost: 0.5, ...given });

const ids = (jobs: readonly Job[]) => jobs.map((one) => one.id);
const MACHINE: Machine = { capacity: CAPACITY, pressure: "normal" };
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
  const lanes = [0, 0.5, 0.6, 40].map((cost) => laneOf(cost, CAPACITY));
  expect(lanes).toEqual(["small", "small", "large", "large"]);
});

describe("admit", () => {
  test("nothing waits, nothing starts", () => {
    expect(admitted([], [])).toBeUndefined();
  });

  test("large jobs share the budget, to the last GB", () => {
    expect(admitted([job(2)], [job(1)])).toBe(2);
    expect(admitted([job(2, { cost: 16 })], [job(1)])).toBe(2);
    expect(admitted([job(2, { cost: 16.1 })], [job(1)])).toBeUndefined();
    expect(admitted([job(3, { cost: 8 })], [job(1), job(2, { cost: 9 })])).toBeUndefined();
  });

  test("a job larger than the budget runs, alone among the large ones", () => {
    const huge = job(2, { cost: 40 });
    expect(admitted([huge], [])).toBe(2);
    expect(admitted([huge], [job(1, { cost: 2 })])).toBeUndefined();
    expect(admitted([job(3, { cost: 2 })], [huge])).toBeUndefined();
  });

  test("large jobs are counted too: light ones do not take every core", () => {
    const light = (id: number) => job(id, { cost: 2 });
    expect(admitted([light(4)], [light(1), light(2), light(3)])).toBe(4);
    expect(admitted([light(5)], [light(1), light(2), light(3), light(4)])).toBeUndefined();
  });

  test("the head of a lane is never overtaken, even by a job that fits", () => {
    expect(admitted([job(2, { cost: 17 }), job(3, { cost: 2 })], [job(1)])).toBeUndefined();
  });

  test("the head is the one of the order, not the oldest", () => {
    expect(admitted([job(1, { servedAt: 50 }), job(2)], [])).toBe(2);
  });

  test("small jobs are weighed and counted too", () => {
    const light = (id: number) => small(id, { cost: 0.1 });
    // The large lane is full, so there is nothing to lend.
    const fullOfLarge = job(0, { cost: 20 });
    expect(admitted([small(2)], [fullOfLarge, small(1)])).toBe(2);
    expect(admitted([small(3)], [fullOfLarge, small(1), small(2)])).toBeUndefined();
    expect(admitted([light(3)], [fullOfLarge, small(1), small(2)])).toBe(3);
    expect(admitted([light(4)], [fullOfLarge, light(1), light(2), light(3)])).toBeUndefined();
  });

  test("the lanes do not wait for each other", () => {
    expect(admitted([small(3)], [job(1, { cost: 40 })])).toBe(3);
    expect(admitted([job(2, { cost: 17 }), small(3)], [job(1)])).toBe(3);
    expect(admitted([job(5), small(4)], [small(1), small(2), small(3)])).toBe(5);
  });

  test("short of memory, large jobs run one at a time and small ones go on", () => {
    const warned: Machine = { ...MACHINE, pressure: "warning" };
    expect(admitted([job(2)], [job(1)], warned)).toBeUndefined();
    expect(admitted([job(2)], [small(1)], warned)).toBe(2);
    expect(admitted([small(2)], [small(1)], warned)).toBe(2);
    expect(admitted([small(2)], [job(1)], warned)).toBe(2);
  });

  test("out of memory, a job starts only when none runs", () => {
    const full: Machine = { ...MACHINE, pressure: "critical" };
    expect(admitted([small(2)], [job(1)], full)).toBeUndefined();
    expect(admitted([job(2)], [small(1)], full)).toBeUndefined();
    expect(admitted([job(1)], [], full)).toBe(1);
  });

  test("the only place left goes to the priority job, then to the oldest", () => {
    const full: Machine = { ...MACHINE, pressure: "critical" };
    expect(admitted([job(1), small(2)], [], full)).toBe(1);
    expect(admitted([job(2), small(1)], [], full)).toBe(1);
    expect(admitted([job(2, { priority: true }), small(1)], [], full)).toBe(2);
  });
});

describe("small jobs borrow what large ones leave", () => {
  // Shares of 20 and 1 GB, 21 together, and room for eight small jobs.
  const WIDE: Capacity = { ...CAPACITY, small: { memory: 1, jobs: 8, each: 0.5 } };
  const wide: Machine = { capacity: WIDE, pressure: "normal" };
  const big = jobOn(WIDE);
  const light = (id: number, cost = 0.5) => big(id, { cost });
  const smalls = (count: number, cost = 0.5) =>
    Array.from({ length: count }, (_, n) => light(n + 1, cost));
  const startable = (waiting: WaitingJob[], running: Job[], machine = wide) =>
    admit(waiting, running, machine)?.id;

  test("beyond their share, while no large job waits", () => {
    expect(startable([light(9)], smalls(2))).toBe(9);
    expect(startable([light(9)], smalls(5))).toBe(9);
  });

  test("not beyond what the large ones leave of the two shares", () => {
    const leaving = (cost: number) => [big(7, { cost }), ...smalls(2)];
    expect(startable([light(9)], leaving(19.5))).toBe(9);
    expect(startable([light(9)], leaving(20))).toBeUndefined();
  });

  test("never more than capacityOf says", () => {
    expect(startable([light(9)], smalls(8, 0.1))).toBeUndefined();
    expect(startable([light(9)], smalls(7, 0.1))).toBe(9);
  });

  test("not while a large job waits", () => {
    const lent = smalls(4);
    expect(startable([light(9), big(10, { cost: 2 })], lent)).toBe(10);
    expect(startable([light(9), big(10, { cost: 21 })], lent)).toBeUndefined();
  });

  test("not under pressure", () => {
    for (const pressure of ["warning", "critical"] as const) {
      expect(startable([light(9)], smalls(2), { ...wide, pressure })).toBeUndefined();
    }
  });

  test("a large job counts what is lent: both lanes and itself fit in the shares", () => {
    const lent = smalls(6);
    expect(startable([big(9, { cost: 18 })], lent)).toBe(9);
    expect(startable([big(9, { cost: 18.5 })], lent)).toBeUndefined();
    expect(startable([big(9, { cost: 8 })], [big(7, { cost: 10 }), ...lent])).toBe(9);
    expect(startable([big(9, { cost: 8.5 })], [big(7, { cost: 10 }), ...lent])).toBeUndefined();
  });

  test("a large job too big for its share runs alone in its lane once the loans are paid back", () => {
    const huge = big(9, { cost: 40 });
    expect(startable([huge], smalls(6))).toBeUndefined();
    expect(startable([huge], smalls(2))).toBe(9);
    expect(startable([huge], [big(7, { cost: 2 })])).toBeUndefined();
  });

  test("a large job waits for the loans that run, whatever small jobs arrive", () => {
    const waiting = (turn: number) => [big(5, { cost: 18.5 }), light(turn)];
    expect(startable(waiting(8), smalls(6))).toBeUndefined();
    expect(startable(waiting(8), smalls(5))).toBe(5);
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
  function turnsOf(jobs: Partial<WaitingJob>[], hardware: Hardware, pressure: Pressure): number {
    const capacity = capacityOf(hardware);
    const job = jobOn(capacity);
    let waiting: Arrived[] = [];
    let running: (Job & { ends: number })[] = [];
    const served = new Map([
      [`small ${SERVED_BEFORE}`, 0],
      [`large ${SERVED_BEFORE}`, 0],
    ]);
    const known = (one: Arrived) => ({
      ...one,
      servedAt: served.get(`${one.lane} ${one.session}`) ?? null,
    });
    let id = 0;
    const arrive = (turn: number, given: Partial<WaitingJob>) => {
      id += 1;
      waiting.push(job(id, { session: 1000 + id, queuedAt: turn, ...given }));
      return id;
    };
    for (let n = 0; n < OTHERS; n++) {
      arrive(-1, { cost: 0.5 });
      arrive(-1, { cost: 4 });
    }
    const last = jobs.map((one) => arrive(0, one)).at(-1);
    for (let turn = 1; turn < END; turn++) {
      running = running.filter((one) => one.ends > turn);
      for (;;) {
        const next = admit(waiting.map(known), running, { capacity, pressure });
        if (!next) break;
        if (next.id === last) return turn;
        served.set(`${next.lane} ${next.session}`, turn);
        running.push({ ...next, ends: turn + RUNS_FOR });
        waiting = waiting.filter((one) => one.id !== next.id);
        arrive(turn, { cost: next.cost });
      }
    }
    return END;
  }

  const small = { cost: 0.5 };
  const large = { cost: 4 };
  const before = { session: SERVED_BEFORE };
  const machines: Hardware[] = [
    { memory: 8, cores: 8 },
    { memory: 16, cores: 10 },
    { memory: 128, cores: 16 },
  ];
  const situations = machines.flatMap((hardware) =>
    (["normal", "warning", "critical"] as const).map((pressure) => ({ ...hardware, pressure })),
  );
  describe.each(situations)("$memory GB, $cores cores, pressure $pressure", (situation) => {
    test.each([
      ["a small job", [small]],
      ["a large job", [large]],
      ["a job larger than the machine", [{ cost: 200 }]],
      ["a small job of a session served before", [{ ...small, ...before }]],
      ["a large job of a session served before", [{ ...large, ...before }]],
      ["the third large job of a session", Array(3).fill({ ...large, ...before })],
    ])("%s starts", (_, jobs) => {
      // At worst one job at a time, and for each job of the session one round of all the others.
      expect(turnsOf(jobs, situation, situation.pressure)).toBeLessThan(
        (jobs.length + 1) * 2 * (OTHERS + 1) * RUNS_FOR,
      );
    });
  });
});
