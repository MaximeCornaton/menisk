import { describe, expect, test } from "bun:test";
import type { Capacity } from "../../src/domain/machine.ts";
import {
  dateSessions,
  inOrder,
  isTurnOfSession,
  type Job,
  type Machine,
  placesIn,
  serve,
  type WaitingJob,
} from "../../src/domain/queue.ts";

/** The one of no Mac: a limit written in the code instead of asked to the machine fails here. */
const CAPACITY: Capacity = { memory: 20, jobs: 4, queueFrom: 1, workers: 1 };

/** A job for a test: only what the test is about is written in it. */
const job = (id: number, given: Partial<WaitingJob> = {}): WaitingJob => ({
  id,
  cost: 4,
  session: id,
  priority: false,
  servedAt: id,
  refusedFor: null,
  ...given,
});

const ids = (jobs: readonly Job[]) => jobs.map((one) => one.id);
const MACHINE: Machine = {
  hardware: { memory: 24, cores: 4 },
  capacity: CAPACITY,
  pressure: "normal",
};
const admitted = (waiting: WaitingJob[], running: Job[] = [], machine = MACHINE) =>
  ids(
    serve(
      waiting,
      running.map((one) => ({ ...one, ran: 0 })),
      machine,
    ).starting,
  );

describe("dateSessions", () => {
  const NOW = 1_000;
  /** A job of a session that arrived at a date, as the store gives them: by id. */
  const arrived = (id: number, session: number, queuedAt: number) => ({ id, session, queuedAt });
  /** Those that wait, dated at `now`, the sessions of `written` having last been served at these dates. */
  const dated = (
    waiting: ReturnType<typeof arrived>[],
    written: Record<number, number> = {},
    now = NOW,
  ) => dateSessions(waiting, (session) => written[session] ?? null, now);
  const dates = (...given: Parameters<typeof dated>) =>
    dated(...given).waiting.map(({ servedAt }) => servedAt);

  test("a session never served counts from the first arrival of its jobs, in whatever order they come", () => {
    const waiting = [arrived(1, 7, 30), arrived(2, 7, 20), arrived(3, 8, 50), arrived(4, 8, 40)];
    expect(dates(waiting)).toEqual([20, 20, 40, 40]);
    expect(dated(waiting).due).toEqual([
      { session: 7, at: 20 },
      { session: 8, at: 40 },
    ]);
  });

  test("a session served counts from its last service, which is not written again", () => {
    const { waiting, due } = dated([arrived(1, 7, 20)], { 7: NOW - 1 });
    expect(waiting).toMatchObject([{ servedAt: NOW - 1 }]);
    expect(due).toEqual([]);
  });

  test("those ahead of the calendar, served or not, come back just before now in their own order", () => {
    const waiting = [arrived(1, 7, 5), arrived(2, 8, NOW + 20), arrived(3, 9, 6)];
    const { due } = dated(waiting, { 7: NOW + 30, 9: NOW + 10 });
    expect(due).toEqual([
      { session: 7, at: NOW - 1 },
      { session: 8, at: NOW - 2 },
      { session: 9, at: NOW - 3 },
    ]);
  });

  test("a date that is now comes back too, so that one served now is after it", () => {
    expect(dates([arrived(1, 7, 5), arrived(2, 8, NOW)], { 7: NOW })).toEqual([NOW - 2, NOW - 1]);
  });

  test("two of one date come back in the order they are given, as they are served", () => {
    const same = { 7: NOW + 5, 8: NOW + 5 };
    expect(dates([arrived(1, 7, 5), arrived(2, 8, 6)], same)).toEqual([NOW - 2, NOW - 1]);
  });

  // Left where it is, the last of them would be passed by those served since it began to wait.
  test("those that come back stay after a date that was just before now", () => {
    const waiting = [arrived(1, 7, 5), arrived(2, 8, 6), arrived(3, 9, 7), arrived(4, 10, 8)];
    const written = { 7: NOW + 3, 8: NOW + 5, 9: NOW - 1, 10: NOW - 50 };
    expect(dates(waiting, written)).toEqual([NOW - 2, NOW - 1, NOW - 3, NOW - 50]);
  });

  test("what it wrote is not written again", () => {
    const waiting = [arrived(1, 7, NOW + 1), arrived(2, 8, 5)];
    const written = Object.fromEntries(dated(waiting).due.map(({ session, at }) => [session, at]));
    expect(dated(waiting, written).due).toEqual([]);
  });

  test("the last service is asked once for each session", () => {
    const asked: number[] = [];
    const lastServed = (session: number) => {
      asked.push(session);
      return null;
    };
    dateSessions([arrived(1, 7, 1), arrived(2, 7, 2), arrived(3, 8, 3)], lastServed, NOW);
    expect(asked).toEqual([7, 8]);
  });
});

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

  test("the session served longest ago first", () => {
    const waiting = [
      job(1, { session: 100, servedAt: 50 }),
      job(2, { session: 200, servedAt: 10 }),
      job(3, { session: 300, servedAt: 30 }),
    ];
    expect(ids(inOrder(waiting))).toEqual([2, 3, 1]);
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

describe("placesIn", () => {
  test("numbers the waiting jobs from 1 in the order they are served", () => {
    const waiting = [job(3), job(5, { priority: true }), job(4)];
    expect(placesIn(waiting).map(({ job: one, place }) => [one.id, place])).toEqual([
      [5, 1],
      [3, 2],
      [4, 3],
    ]);
  });
});

describe("serve", () => {
  test("nothing waits, nothing starts", () => {
    expect(admitted([])).toEqual([]);
  });

  test("all the jobs that fit together start, in the order", () => {
    expect(admitted([job(1), job(2), job(3)])).toEqual([1, 2, 3]);
    expect(admitted([job(1), job(2, { cost: 10 }), job(3, { cost: 7 })])).toEqual([1, 2]);
    expect(admitted([job(2), job(1, { cost: 0.5 }), job(3)])).toEqual([1, 2, 3]);
  });

  test("the place of those before is kept, whoever asks first", () => {
    const [first, second, third] = [job(1, { cost: 10 }), job(2, { cost: 10 }), job(3)];
    expect(admitted([first, second, third])).toEqual([1, 2]);
    expect(admitted([first, third], [second])).toEqual([1]);
    expect(admitted([second, third], [first])).toEqual([2]);
  });

  test("the jobs share the budget, to the last GB", () => {
    expect(admitted([job(2, { cost: 16 })], [job(1)])).toEqual([2]);
    expect(admitted([job(2, { cost: 16.1 })], [job(1)])).toEqual([]);
    expect(admitted([job(3, { cost: 8 })], [job(1), job(2, { cost: 9 })])).toEqual([]);
  });

  test("a job larger than the budget runs alone", () => {
    const huge = job(2, { cost: 40 });
    expect(admitted([huge])).toEqual([2]);
    expect(admitted([huge], [job(1, { cost: 0.5 })])).toEqual([]);
    expect(admitted([job(3, { cost: 0.5 })], [huge])).toEqual([]);
  });

  test("the jobs are counted too: light ones do not take every core", () => {
    const light = (id: number) => job(id, { cost: 0.1 });
    expect(admitted([light(4)], [light(1), light(2), light(3)])).toEqual([4]);
    expect(admitted([light(5)], [light(1), light(2), light(3), light(4)])).toEqual([]);
  });

  test("the first refused is the one of the order, not the oldest", () => {
    const [served, other] = [job(1, { servedAt: 50, cost: 11 }), job(2, { cost: 11 })];
    expect(admitted([served, other])).toEqual([2]);
  });

  test("out of memory, a job starts only when none runs, and the only place goes to the priority job", () => {
    const full: Machine = { ...MACHINE, pressure: "critical" };
    expect(admitted([job(2)], [job(1)], full)).toEqual([]);
    expect(admitted([job(2), job(1)], [], full)).toEqual([1]);
    expect(admitted([job(2, { priority: true }), job(1)], [], full)).toEqual([2]);
  });
});

describe("the turn of a session", () => {
  test("is the start of its first job, not of one that passes before it", () => {
    const first = job(1, { session: 100 });
    const second = job(2, { session: 100 });
    const waiting = [first, second, job(0, { session: 200 })];
    expect(isTurnOfSession(first, waiting)).toBe(true);
    expect(isTurnOfSession(second, waiting)).toBe(false);
    expect(isTurnOfSession({ ...second, priority: true }, waiting)).toBe(true);
  });

  test("whoever starts before the first, and whoever arrives then, it stays the first", () => {
    let seed = 11;
    const pick = (below: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    const NOW = 1000;
    const AFTER_ALL = NOW + 2;
    let kept = 0;
    for (let round = 0; round < 20_000; round++) {
      const served = new Map(
        [1, 2, 3, 4].map((session) => [session, pick(3) ? pick(NOW) : null] as const),
      );
      const some = (id: number, queuedAt: number) => ({
        ...job(id, { cost: 1.5 + pick(8), session: 1 + pick(4), priority: pick(6) === 0 }),
        queuedAt,
      });
      const jobs = Array.from({ length: 2 + pick(6) }, (_, n) => some(n, n));
      const arrival = some(jobs.length, NOW + 1);
      const dated = (all: typeof jobs, dates: typeof served) =>
        dateSessions(all, (session) => dates.get(session) ?? null, AFTER_ALL);
      const { waiting, due } = dated(jobs, served);
      const others = serve(waiting, [], MACHINE).starting.slice(1);
      const starts = others[pick(others.length || 1)];
      if (!starts) continue;
      // The start writes the dates that are due with its turn.
      const after = new Map(served);
      for (const { session, at } of due) after.set(session, at);
      if (isTurnOfSession(starts, waiting)) after.set(starts.session, NOW);
      const firstOf = (...given: Parameters<typeof dated>) =>
        inOrder(dated(...given).waiting)[0]?.id;
      const left = jobs.filter((one) => one.id !== starts.id);
      const first = firstOf(jobs, served);
      // An arrival may pass by its own right, a start never makes it pass.
      if (firstOf([...jobs, arrival], served) !== first) continue;
      kept++;
      expect(firstOf([...left, arrival], after)).toBe(first);
    }
    expect(kept).toBeGreaterThan(1000);
  });
});
