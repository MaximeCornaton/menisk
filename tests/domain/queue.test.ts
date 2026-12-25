import { describe, expect, test } from "bun:test";
import type { Stamp } from "../../src/domain/awake.ts";
import { type Capacity, capacityOf, type Hardware } from "../../src/domain/machine.ts";
import {
  dateSessions,
  HEAD_PATIENCE,
  inLane,
  inOrder,
  isTurnOfSession,
  type Job,
  jobsAtOnce,
  type Lane,
  laneOf,
  type Machine,
  type Pressure,
  placesIn,
  serve,
  type TurnKey,
  turnId,
  type WaitingJob,
} from "../../src/domain/queue.ts";
import {
  type HeldRefusal,
  refusalChanges,
  refusalId,
  refusedFor,
} from "../../src/domain/refusal.ts";
import { MINUTE } from "../../src/domain/units.ts";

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
      servedAt: id,
      refusedFor: null,
      ...given,
    };
  };
const job = jobOn(CAPACITY);
const small = (id: number, given: Partial<WaitingJob> = {}) => job(id, { cost: 0.5, ...given });

const ids = (jobs: readonly Job[]) => jobs.map((one) => one.id);
const MACHINE: Machine = { capacity: CAPACITY, pressure: "normal" };
const admitted = (waiting: WaitingJob[], running: Job[], machine = MACHINE) =>
  ids(serve(waiting, running, machine).starting);

describe("dateSessions", () => {
  const NOW = 1_000;
  /** A job of a session that arrived at a date, as the store gives them: by id. */
  const arrived = (id: number, session: number, queuedAt: number, lane: Lane = "large") => ({
    id,
    lane,
    session,
    queuedAt,
  });
  /** Those that wait, dated at `now`, the lanes having last served the sessions of `written` (in both) at these dates. */
  const dated = (
    waiting: ReturnType<typeof arrived>[],
    written: Record<number, number> = {},
    now = NOW,
  ) => dateSessions(waiting, ({ session }) => written[session] ?? null, now);
  const dates = (...given: Parameters<typeof dated>) =>
    dated(...given).waiting.map(({ servedAt }) => servedAt);

  test("a session never served counts from the first arrival of its jobs in the lane, in whatever order they come", () => {
    const waiting = [
      arrived(1, 7, 20),
      arrived(2, 7, 30),
      arrived(3, 7, 25, "small"),
      arrived(4, 8, 50),
      arrived(5, 8, 40),
    ];
    expect(dates(waiting)).toEqual([20, 20, 25, 40, 40]);
    expect(dated(waiting).due).toEqual([
      { lane: "large", session: 7, at: 20 },
      { lane: "small", session: 7, at: 25 },
      { lane: "large", session: 8, at: 40 },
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
      { lane: "large", session: 7, at: NOW - 1 },
      { lane: "large", session: 8, at: NOW - 2 },
      { lane: "large", session: 9, at: NOW - 3 },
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

  test("the last service is asked once for each session of a lane", () => {
    const asked: string[] = [];
    const lastServed = ({ lane, session }: TurnKey) => {
      asked.push(`${lane} ${session}`);
      return null;
    };
    dateSessions([arrived(1, 7, 1), arrived(2, 7, 2), arrived(3, 7, 3, "small")], lastServed, NOW);
    expect(asked).toEqual(["large 7", "small 7"]);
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
  test("numbers the jobs of one lane from 1 in the order it serves them, whatever waits in the other", () => {
    const waiting = [small(1), job(3), small(2), job(5, { priority: true }), job(4)];
    expect(placesIn(waiting, "large").map(({ job: one, place }) => [one.id, place])).toEqual([
      [5, 1],
      [3, 2],
      [4, 3],
    ]);
    expect(placesIn(waiting, "small").map(({ job: one, place }) => [one.id, place])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });
});

test("the lane follows from the memory a job needs", () => {
  const lanes = [0, 0.5, 0.6, 40].map((cost) => laneOf(cost, CAPACITY));
  expect(lanes).toEqual(["small", "small", "large", "large"]);
});

describe("serve", () => {
  test("nothing waits, nothing starts", () => {
    expect(admitted([], [])).toEqual([]);
  });

  test("all the jobs of a lane that fit together start, in the order", () => {
    expect(admitted([job(1), job(2), job(3)], [])).toEqual([1, 2, 3]);
    expect(admitted([job(1), job(2, { cost: 10 }), job(3, { cost: 7 })], [])).toEqual([1, 2]);
    expect(admitted([small(4), small(2), small(3)], [])).toEqual([2, 3]);
    expect(admitted([job(1), small(2), job(3), small(4)], [])).toEqual([2, 4, 1, 3]);
  });

  test("the place of those before is kept, whoever asks first", () => {
    const [first, second, third] = [job(1, { cost: 10 }), job(2, { cost: 10 }), job(3)];
    expect(admitted([first, second, third], [])).toEqual([1, 2]);
    expect(admitted([first, third], [second])).toEqual([1]);
    expect(admitted([second, third], [first])).toEqual([2]);
  });

  test("a job larger than the budget starts with no other large one", () => {
    const huge = (id: number) => job(id, { cost: 40 });
    expect(admitted([huge(1), job(2)], [])).toEqual([1]);
    expect(admitted([job(1), huge(2), job(3)], [])).toEqual([1, 3]);
    const spent = job(2, { cost: 40, refusedFor: HEAD_PATIENCE });
    expect(admitted([job(1), spent, job(3)], [])).toEqual([1]);
  });

  test("large jobs share the budget, to the last GB", () => {
    expect(admitted([job(2)], [job(1)])).toEqual([2]);
    expect(admitted([job(2, { cost: 16 })], [job(1)])).toEqual([2]);
    expect(admitted([job(2, { cost: 16.1 })], [job(1)])).toEqual([]);
    expect(admitted([job(3, { cost: 8 })], [job(1), job(2, { cost: 9 })])).toEqual([]);
  });

  test("a job larger than the budget runs, alone among the large ones", () => {
    const huge = job(2, { cost: 40 });
    expect(admitted([huge], [])).toEqual([2]);
    expect(admitted([huge], [job(1, { cost: 2 })])).toEqual([]);
    expect(admitted([job(3, { cost: 2 })], [huge])).toEqual([]);
  });

  test("large jobs are counted too: light ones do not take every core", () => {
    const light = (id: number) => job(id, { cost: 2 });
    expect(admitted([light(4)], [light(1), light(2), light(3)])).toEqual([4]);
    expect(admitted([light(5)], [light(1), light(2), light(3), light(4)])).toEqual([]);
  });

  test("a refused job is passed by what fits while it has patience, then closes its lane", () => {
    const waiting = (refusedFor: number) => [job(2, { cost: 17, refusedFor }), job(3, { cost: 2 })];
    expect(admitted(waiting(0), [job(1)])).toEqual([3]);
    expect(admitted(waiting(HEAD_PATIENCE), [job(1)])).toEqual([]);
  });

  test("the head is the one of the order, not the oldest", () => {
    const [served, other] = [job(1, { servedAt: 50, cost: 11 }), job(2, { cost: 11 })];
    expect(admitted([served, other], [])).toEqual([2]);
  });

  test("small jobs are weighed and counted too", () => {
    const light = (id: number) => small(id, { cost: 0.1 });
    expect(admitted([small(2)], [small(1)])).toEqual([2]);
    expect(admitted([small(3)], [small(1), small(2)])).toEqual([]);
    expect(admitted([light(3)], [small(1), small(2)])).toEqual([3]);
    expect(admitted([light(4)], [light(1), light(2), light(3)])).toEqual([]);
  });

  test("the lanes do not wait for each other", () => {
    expect(admitted([small(3)], [job(1, { cost: 40 })])).toEqual([3]);
    expect(admitted([job(2, { cost: 17 }), small(3)], [job(1)])).toEqual([3]);
    expect(admitted([job(5), small(4)], [small(1), small(2), small(3)])).toEqual([5]);
  });

  test.each<[Pressure, number, number]>([
    ["normal", 3, 4],
    ["warning", 3, 1],
    ["critical", 1, 1],
  ])("with %s pressure, small jobs run %i at once and large ones %i", (pressure, small, large) => {
    const machine = { ...MACHINE, pressure };
    expect([jobsAtOnce("small", machine), jobsAtOnce("large", machine)]).toEqual([small, large]);
  });

  test("short of memory, large jobs run one at a time and small ones go on", () => {
    const warned: Machine = { ...MACHINE, pressure: "warning" };
    expect(admitted([job(2)], [job(1)], warned)).toEqual([]);
    expect(admitted([job(2)], [small(1)], warned)).toEqual([2]);
    expect(admitted([small(2)], [small(1)], warned)).toEqual([2]);
    expect(admitted([small(2)], [job(1)], warned)).toEqual([2]);
  });

  test("out of memory, a job starts only when none runs", () => {
    const full: Machine = { ...MACHINE, pressure: "critical" };
    expect(admitted([small(2)], [job(1)], full)).toEqual([]);
    expect(admitted([job(2)], [small(1)], full)).toEqual([]);
    expect(admitted([job(1)], [], full)).toEqual([1]);
  });

  test("the only place left goes to the priority job, then to the oldest", () => {
    const full: Machine = { ...MACHINE, pressure: "critical" };
    expect(admitted([job(1), small(2)], [], full)).toEqual([1]);
    expect(admitted([job(2), small(1)], [], full)).toEqual([1]);
    expect(admitted([job(2, { priority: true }), small(1)], [], full)).toEqual([2]);
  });
});

describe("the turn of a session", () => {
  test("is the start of its first job in the lane, not of one that passes before it", () => {
    const first = job(1, { session: 100 });
    const second = job(2, { session: 100 });
    const other = small(3, { session: 100 });
    const waiting = [first, second, other, job(0, { session: 200 })];
    expect(isTurnOfSession(first, waiting)).toBe(true);
    expect(isTurnOfSession(second, waiting)).toBe(false);
    expect(isTurnOfSession(other, waiting)).toBe(true);
    expect(isTurnOfSession({ ...second, priority: true }, waiting)).toBe(true);
  });

  test("whoever starts before the first of a lane, and whoever arrives then, it stays the first", () => {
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
        dateSessions(all, ({ session }) => dates.get(session) ?? null, AFTER_ALL);
      const { waiting, due } = dated(jobs, served);
      const others = serve(waiting, [], MACHINE).starting.slice(1);
      const starts = others[pick(others.length || 1)];
      if (!starts) continue;
      // The start writes the dates that are due with its turn.
      const after = new Map(served);
      for (const { session, at } of due) after.set(session, at);
      if (isTurnOfSession(starts, waiting)) after.set(starts.session, NOW);
      const firstOf = (...given: Parameters<typeof dated>) =>
        inOrder(inLane(dated(...given).waiting, "large"))[0]?.id;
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

describe("nobody waits for ever", () => {
  const END = 2000;
  const RUNS_FOR = 2;
  const OTHERS = 10;
  const SERVED_BEFORE = 1;
  /** One turn of the simulation is a minute. */
  const PATIENCE_TURNS = HEAD_PATIENCE / MINUTE;

  type Arrived = Omit<WaitingJob, "servedAt" | "refusedFor"> & { queuedAt: number };

  /**
   * The last service of each session and the refusals, kept as the store keeps them and changed by the rules of
   * the program. Each job that arrives is a command line of its own. Not `QueueModel`, where one job asks: here nobody
   * does, and the last that may start does.
   */
  function keptTurns(served: Map<string, number>) {
    const held = new Map<string, HeldRefusal>();
    const lastServed = (turn: TurnKey) => served.get(turnId(turn)) ?? null;
    const refused = (one: Arrived, now: Stamp) => {
      const asked = { ...one, commandId: `job ${one.id}` };
      return {
        ...asked,
        refusedFor: refusedFor(held.get(refusalId(asked)), now),
      };
    };
    /** One poll: the refusals are recorded, and the last job that may start does. */
    const poll = (waiting: Arrived[], running: Job[], machine: Machine, at: number) => {
      const now = { wall: at, awake: at };
      const known = waiting.map((one) => refused(one, now));
      const { waiting: seen, due } = dateSessions(known, lastServed, at);
      const { starting, heads } = serve(seen, running, machine);
      const next = starting.at(-1);
      const { kept, ended } = refusalChanges({ held, waiting: seen, heads, started: next, now });
      for (const one of ended) held.delete(refusalId(one));
      for (const one of kept) held.set(refusalId(one), one);
      for (const one of due) served.set(turnId(one), one.at);
      if (next && isTurnOfSession(next, seen)) served.set(turnId(next), at);
      return next;
    };
    return { poll };
  }

  /**
   * How many turns the last of these jobs waits, on a machine that never catches up: others wait
   * in both lanes already, and each job that starts is replaced at once by one of a new session.
   */
  function turnsOf(jobs: Partial<WaitingJob>[], hardware: Hardware, pressure: Pressure): number {
    const capacity = capacityOf(hardware);
    const job = jobOn(capacity);
    let waiting: Arrived[] = [];
    let running: (Job & { ends: number })[] = [];
    const turns = keptTurns(
      new Map([
        [`small ${SERVED_BEFORE}`, 0],
        [`large ${SERVED_BEFORE}`, 0],
      ]),
    );
    let id = 0;
    const arrive = (turn: number, given: Partial<WaitingJob>) => {
      id += 1;
      waiting.push({ ...job(id, { session: 1000 + id, ...given }), queuedAt: turn * MINUTE });
      return id;
    };
    for (let n = 0; n < OTHERS; n++) {
      arrive(-1, { cost: 0.5 });
      arrive(-1, { cost: 4 });
    }
    const last = jobs.map((one) => arrive(0, one)).at(-1);
    for (let turn = 1; turn < END; turn++) {
      running = running.filter((one) => one.ends > turn);
      // All those that may start do within the turn, the last of them first.
      for (;;) {
        const next = turns.poll(waiting, running, { capacity, pressure }, turn * MINUTE);
        if (!next) break;
        if (next.id === last) return turn;
        running.push({ ...next, ends: turn + RUNS_FOR });
        waiting = waiting.filter((one) => one.id !== next.id);
        arrive(turn, { cost: next.cost });
      }
    }
    return END;
  }

  test("a job waits its ten minutes, then at most as long as the longest of what passed it", () => {
    const LIMIT = 45;
    const ten: Machine = {
      capacity: { ...CAPACITY, large: { memory: 10, jobs: 4 } },
      pressure: "normal",
    };
    const job = jobOn(ten.capacity);
    const turns = keptTurns(new Map());
    const head = { ...job(2, { cost: 9 }), queuedAt: 0 };
    let waiting: Arrived[] = [head];
    let running: (Job & { ends: number })[] = [{ ...job(1, { cost: 2 }), ends: 1 + LIMIT }];
    let started = END;
    for (let turn = 1; turn < END && started === END; turn++) {
      running = running.filter((one) => one.ends > turn);
      // A job that fits beside the first arrives at each turn, and runs to its whole limit.
      waiting.push({ ...job(turn + 2, { cost: 2 }), queuedAt: turn });
      for (;;) {
        const next = turns.poll(waiting, running, ten, turn * MINUTE);
        if (!next) break;
        if (next.id === head.id) started = turn;
        running.push({ ...next, ends: turn + LIMIT });
        waiting = waiting.filter((one) => one.id !== next.id);
      }
    }
    expect(started).toBeGreaterThan(PATIENCE_TURNS);
    expect(started).toBeLessThanOrEqual(1 + PATIENCE_TURNS + LIMIT);
  });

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
      // At worst one job at a time, each passed for its whole patience, and for each job of the session one
      // round of all the others.
      expect(turnsOf(jobs, situation, situation.pressure)).toBeLessThan(
        (jobs.length + 1) * 2 * (OTHERS + 1) * (PATIENCE_TURNS + RUNS_FOR),
      );
    });
  });
});
