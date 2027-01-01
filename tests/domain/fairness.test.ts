import { describe, expect, test } from "bun:test";
import { type Hardware, SHARE_BOOKED_WHEN_SHORT } from "../../src/domain/machine.ts";
import {
  HEAD_PATIENCE,
  inOrder,
  type Machine,
  type Pressure,
  refusal,
  roomOf,
  serve,
  type WaitingJob,
} from "../../src/domain/queue.ts";
import { MINUTE } from "../../src/domain/units.ts";
import { sequence } from "../turns-book.ts";
import { machineAt, SIXTEEN } from "./machines.ts";
import { type Arrival, minute, PlayedQueue } from "./played-queue.ts";

/** One turn of a played queue is a minute. */
const PATIENCE_TURNS = HEAD_PATIENCE / MINUTE;

/** GB that may be booked at once on the machine of the named cases. */
const BUDGET = machineAt().capacity.memory;

const arrival = (id: number, cost: number, given: Partial<Arrival> = {}): Arrival => ({
  id,
  cost,
  session: id,
  priority: false,
  commandId: `command ${id}`,
  ...given,
});

/** One pass over what the queue holds at a minute, and nothing written. */
const passOf = (queue: PlayedQueue, machine: Machine, at: number) => {
  const { waiting, running } = queue.read(minute(at));
  return { waiting, running, ...serve(waiting, running, machine) };
};

/**
 * Starts what may start at a minute, each job asking in the order `choose` gives; a poll is made even when none may,
 * so that what a poll writes is written.
 */
function starts(
  queue: PlayedQueue,
  machine: Machine,
  at: number,
  choose: (starting: number[]) => number | undefined = ([first]) => first,
): number[] {
  const started: number[] = [];
  for (;;) {
    const next = choose(passOf(queue, machine, at).starting.map(({ id }) => id));
    const asker = next ?? queue.waiting[0]?.id;
    if (asker === undefined) return started;
    queue.poll(asker, machine, at);
    if (next === undefined) return started;
    started.push(next);
  }
}

/** A queue where these run since minute 0 and those wait since minute 1, all of them asked then. */
function queueOf(running: Arrival[], waiting: Arrival[], machine = machineAt()): PlayedQueue {
  const queue = new PlayedQueue();
  for (const job of running) queue.arrive(job, 0);
  expect(starts(queue, machine, 0)).toEqual(running.map(({ id }) => id));
  for (const job of waiting) queue.arrive(job, 1);
  return queue;
}

describe("an owed job keeps its room", () => {
  /** Three of these run, and a fourth does not fit. */
  const THIRD = BUDGET * 0.3;
  const runs = [arrival(1, THIRD), arrival(2, THIRD), arrival(3, THIRD)];
  /** Fits beside the three. */
  const LITTLE = BUDGET * 0.05;

  /** The head has asked a minute after it came, and the little job comes once it is owed. */
  function owedThenLittle(head: Arrival) {
    const queue = queueOf(runs, [head]);
    expect(starts(queue, machineAt(), 1)).toEqual([]);
    const later = 1 + PATIENCE_TURNS;
    queue.arrive(arrival(9, LITTLE), later);
    return { queue, later };
  }

  test("a small job passes an owed one that keeps its room", () => {
    const { queue, later } = owedThenLittle(arrival(4, THIRD));
    expect(starts(queue, machineAt(), later)).toEqual([9]);
  });

  test("and does not pass one that does not", () => {
    const { queue, later } = owedThenLittle(arrival(4, BUDGET - LITTLE / 2));
    const { standings } = passOf(queue, machineAt(), later);
    expect(standings.get(9)).toMatchObject({ kind: "behind", owed: 4 });
    expect(starts(queue, machineAt(), later)).toEqual([]);
  });

  test("none passes an owed job larger than the budget, which waits for an empty queue", () => {
    const { queue, later } = owedThenLittle(arrival(4, BUDGET * 2));
    expect(starts(queue, machineAt(), later)).toEqual([]);
    queue.end(new Set([1, 2, 3]));
    expect(starts(queue, machineAt(), later + 1)).toEqual([4]);
  });

  test("a small job does not pass a second owed one behind the first", () => {
    const [first, second] = [arrival(4, THIRD), arrival(5, BUDGET - LITTLE / 2)];
    const queue = queueOf(runs, [second]);
    // The second is the head first, and owed; then the first comes ahead of it, by its priority.
    expect(starts(queue, machineAt(), 1)).toEqual([]);
    const later = 1 + PATIENCE_TURNS;
    queue.arrive({ ...first, priority: true }, later);
    queue.arrive(arrival(9, LITTLE), later);
    const { waiting, standings } = passOf(queue, machineAt(), later);
    expect(inOrder(waiting).map(({ id }) => id)).toEqual([4, 5, 9]);
    expect(standings.get(9)).toMatchObject({ kind: "behind", owed: 5 });
    expect(starts(queue, machineAt(), later)).toEqual([]);
  });

  test("nor the second of two priority jobs that do not fit, however many small ones come one after the other", () => {
    const [first, second] = [arrival(4, THIRD), arrival(5, BUDGET - LITTLE * 1.5)];
    const queue = queueOf(
      runs,
      [first, second].map((job) => ({ ...job, priority: true })),
    );
    expect(starts(queue, machineAt(), 1)).toEqual([]);
    queue.arrive(arrival(8, LITTLE), 2);
    expect(starts(queue, machineAt(), 2)).toEqual([8]);
    // Each alone leaves the second its room, and the two together do not.
    queue.arrive(arrival(9, LITTLE), 3);
    expect(passOf(queue, machineAt(), 3).standings.get(9)).toMatchObject({ owed: 5 });
    expect(starts(queue, machineAt(), 3)).toEqual([]);
  });

  test("when the pressure changes while passers run, it starts once they and the older ones have ended", () => {
    const short = machineAt(SIXTEEN, "warning");
    const head = arrival(2, roomOf(short));
    /** Fits the budget beside the head, and beside what runs. */
    const passer = (BUDGET - head.cost) / 2;
    const queue = queueOf([arrival(1, BUDGET - passer * 1.5)], [head]);
    expect(starts(queue, machineAt(), 1)).toEqual([]);
    const owed = 1 + PATIENCE_TURNS;
    queue.arrive(arrival(3, passer), owed);
    expect(starts(queue, machineAt(), owed)).toEqual([3]);
    queue.end(new Set([1]));
    queue.arrive(arrival(4, passer / 4), owed + 1);
    expect(starts(queue, short, owed + 1)).toEqual([]);
    queue.end(new Set([3]));
    expect(starts(queue, short, owed + 2)).toEqual([2]);
  });
});

/** An owed job as it is followed to its start. */
interface Followed {
  /** What ran as it became owed, and at the last change of pressure since: what it may wait for the end of. */
  awaited: Set<number>;
  /** The first minute it would have fit beside what is left of `awaited`: its start under the rule of 0.19.6. */
  free?: number;
  /** Whether a job ahead of it in the order has started since, which the bound does not speak of. */
  overtaken: boolean;
}

/** What random queues showed of their owed jobs. */
interface Tally {
  owed: number;
  /** Started, with no job ahead of them started since. */
  held: number;
  /** Minutes each of these started after its `free`, the ones that did. */
  delays: number[];
  late: string[];
}

const SHARES_OF_BUDGET = [0.02, 0.04, 0.15, 0.3, 0.3, 0.5, 0.9, 1.05];
const PRESSURES: Pressure[] = ["normal", "normal", "warning", "critical"];
const SESSIONS = 5;
const TURNS = 200;

/** Whether a job that does not start is owed its room: a priority job is at once. */
const isOwed = (job: WaitingJob) => job.priority || (job.refusedFor ?? 0) >= HEAD_PATIENCE;

/** One random queue, with arrivals, cancels, priorities and several sessions, played turn by turn. */
function play(seed: number, changing: boolean, tally: Tally): void {
  const pick = sequence(seed);
  const queue = new PlayedQueue();
  const ends = new Map<number, number>();
  const followed = new Map<number, Followed>();
  const cancelled: Arrival[] = [];
  let machine = machineAt();
  let id = 0;
  for (let turn = 1; turn < TURNS; turn++) {
    queue.end(new Set([...ends].filter(([, end]) => end <= turn).map(([job]) => job)));
    const pressure = changing && pick(15) === 0 ? PRESSURES[pick(PRESSURES.length)] : undefined;
    if (pressure && pressure !== machine.pressure) {
      machine = { ...machine, pressure };
      for (const one of followed.values()) {
        for (const job of queue.running) one.awaited.add(job.id);
        delete one.free;
      }
    }
    const given = pick(8) === 0 ? queue.waiting[pick(queue.waiting.length || 1)] : undefined;
    if (given) {
      queue.cancel(given.id);
      followed.delete(given.id);
      cancelled.push(given);
    }
    for (let more = pick(4) === 0 ? 1 + pick(2) : 0; more > 0; more--) {
      id++;
      const again = pick(6) === 0 ? cancelled.shift() : undefined;
      const cost = (SHARES_OF_BUDGET[pick(SHARES_OF_BUDGET.length)] ?? 1) * BUDGET;
      const fresh = arrival(id, cost, { session: 1 + pick(SESSIONS), priority: pick(12) === 0 });
      queue.arrive(again ? { ...again, id } : fresh, turn);
    }
    const ran = new Set(queue.running.map((job) => job.id));
    for (;;) {
      const { waiting, starting } = passOf(queue, machine, turn);
      for (const job of waiting) {
        if (starting.includes(job) || followed.has(job.id) || !isOwed(job)) continue;
        followed.set(job.id, { awaited: new Set(ran), overtaken: false });
        tally.owed++;
      }
      const next = starting[pick(starting.length || 1)];
      const asker = next?.id ?? waiting[0]?.id;
      if (asker === undefined) break;
      queue.poll(asker, machine, turn);
      if (!next) break;
      const order = inOrder(waiting).map((job) => job.id);
      for (const [other, one] of followed) {
        const place = order.indexOf(other);
        if (order.indexOf(next.id) < place) one.overtaken = true;
      }
      const mine = followed.get(next.id);
      followed.delete(next.id);
      if (mine && !mine.overtaken) {
        tally.held++;
        const delay = turn - (mine.free ?? turn);
        if (delay > 0) tally.delays.push(delay);
      }
      ends.set(next.id, turn + 1 + pick(40));
      ran.add(next.id);
    }
    judge(queue, machine, turn, followed, tally, `seed ${seed}, minute ${turn}`);
  }
}

/** After a turn: which owed jobs could have started as before, and which are late. */
function judge(
  queue: PlayedQueue,
  machine: Machine,
  turn: number,
  followed: Map<number, Followed>,
  tally: Tally,
  where: string,
): void {
  const { waiting, running, standings } = passOf(queue, machine, turn);
  for (const [id, one] of followed) {
    const job = waiting.find((other) => other.id === id);
    if (!job) continue;
    const left = running.filter((other) => one.awaited.has(other.id));
    if (one.free === undefined && !refusal(job, left, machine)) one.free = turn;
    // One behind an owed job ahead of it waits for that one too: the rule gives it its room first.
    if (left.length === 0 && !one.overtaken && standings.get(id)?.kind !== "behind") {
      tally.late.push(`job ${id}, ${where}`);
      followed.delete(id);
    }
  }
}

test.each([
  ["a constant pressure", false],
  ["a pressure that changes", true],
])(
  "random queues under %s: no owed job starts after what it waits for has ended",
  (name, changing) => {
    const tally: Tally = { owed: 0, held: 0, delays: [], late: [] };
    for (let seed = 1; seed <= 12; seed++) play(seed * 7919, changing, tally);
    expect(tally.late).toEqual([]);
    expect(tally.held).toBeGreaterThan(20);
    const delays = tally.delays.toSorted((a, b) => a - b);
    console.log(
      `${name}: ${tally.owed} owed jobs, ${tally.held} not overtaken; of these ${delays.length} started after`,
      `the first minute enough had ended, by ${delays[Math.floor(delays.length / 2)] ?? 0} min in the median,`,
      `${delays.at(-1) ?? 0} at most`,
    );
  },
);

describe("nobody waits for ever", () => {
  const END = 2000;
  const RUNS_FOR = 2;
  const OTHERS = 10;
  const SERVED_BEFORE = 1;

  /** The last that may start asks first. */
  const last = (starting: number[]) => starting.at(-1);

  /**
   * How many turns the last of these jobs waits, on a machine that never catches up: others wait already, and each
   * job that starts is replaced at once by one of a new session.
   */
  function turnsOf(jobs: Partial<Arrival>[], hardware: Hardware, pressure: Pressure): number {
    const machine = machineAt(hardware, pressure);
    const queue = new PlayedQueue();
    queue.turns.serve(SERVED_BEFORE, 0);
    let id = 0;
    const arrive = (turn: number, given: Partial<Arrival>) => {
      id += 1;
      queue.arrive(arrival(id, 4, { session: 1000 + id, ...given }), turn);
      return id;
    };
    for (let n = 0; n < OTHERS; n++) {
      arrive(-1, { cost: 0.5 });
      arrive(-1, { cost: 4 });
    }
    const awaited = jobs.map((one) => arrive(0, one)).at(-1);
    const ends = new Map<number, number>();
    for (let turn = 1; turn < END; turn++) {
      queue.end(new Set([...ends].filter(([, end]) => end <= turn).map(([job]) => job)));
      // All those that may start do within the turn.
      for (;;) {
        const next = passOf(queue, machine, turn).starting.at(-1);
        const asker = next ?? queue.waiting[0];
        if (!asker) break;
        queue.poll(asker.id, machine, turn);
        if (!next) break;
        if (next.id === awaited) return turn;
        ends.set(next.id, turn + RUNS_FOR);
        arrive(turn, { cost: next.cost });
      }
    }
    return END;
  }

  test("a job waits its ten minutes, then at most as long as the longest of what passed it", () => {
    const LIMIT = 45;
    const machine = machineAt();
    const queue = queueOf([arrival(1, BUDGET * 0.2)], [arrival(2, BUDGET * 0.9)], machine);
    let started = END;
    for (let turn = 1; turn < END && started === END; turn++) {
      if (turn === LIMIT) queue.end(new Set([1]));
      queue.end(
        new Set(
          queue.running
            .filter((job) => job.startedAt + LIMIT * MINUTE <= turn * MINUTE)
            .map((job) => job.id),
        ),
      );
      // A job that fits beside the first arrives at each turn, and runs to its whole limit.
      queue.arrive(arrival(turn + 2, BUDGET * 0.2), turn);
      if (starts(queue, machine, turn, last).includes(2)) started = turn;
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

describe("the room", () => {
  test("is the budget, its share of the machine under warning and never above the budget, nothing when critical", () => {
    const short = machineAt(SIXTEEN, "warning");
    expect(roomOf(short)).toBe(Math.min(BUDGET, SHARE_BOOKED_WHEN_SHORT * SIXTEEN.memory));
    expect([roomOf(machineAt()), roomOf(machineAt(SIXTEEN, "critical"))]).toEqual([BUDGET, 0]);
  });
});
