import { describe, expect, test } from "bun:test";
import type { Capacity } from "../../src/domain/machine.ts";
import {
  HEAD_PATIENCE,
  inLane,
  inOrder,
  type Job,
  LANES,
  laneOf,
  type Machine,
  type Pressure,
  pressureReason,
  refusal,
  type Standing,
  serve,
  type WaitingJob,
  type WaitReason,
} from "../../src/domain/queue.ts";
import { at } from "../support.ts";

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
  servedAt: id,
  refusedFor: null,
  ...given,
});
/** A turn whose patience has run out: the lane closes at its refused job. */
const SPENT = { refusedFor: HEAD_PATIENCE };
/** The standing of the first job a lane refuses, while it has its whole patience. */
const passed = (reason: WaitReason): Standing => ({
  kind: "refused",
  reason,
  passable: HEAD_PATIENCE,
});
const closing = (reason: WaitReason): Standing => ({ kind: "refused", reason });
const machine = (pressure: Pressure): Machine => ({ capacity: CAPACITY, pressure });

const standingsOf = (waiting: WaitingJob[], running: Job[], pressure: Pressure) =>
  serve(waiting, running, machine(pressure)).standings;

/** The reason of each refused job, by job id. */
const refusals = (waiting: WaitingJob[], running: Job[], pressure: Pressure) =>
  new Map(
    [...standingsOf(waiting, running, pressure)].flatMap(([id, standing]) =>
      standing.kind === "refused" ? [[id, standing.reason] as const] : [],
    ),
  );

describe("why a job waits", () => {
  test("the lane holds as many jobs as it takes at once", () => {
    const running = [job(1, 4), job(2, 4), job(3, 4)];
    expect(refusals([job(4, 4)], running, "normal").get(4)).toEqual({ why: "at once", jobs: 3 });
  });

  test("the lane lacks memory, and by how much: what it holds beside the job, less its budget", () => {
    expect(refusals([job(2, 12)], [job(1, 10)], "normal").get(2)).toEqual({
      why: "memory",
      gb: 2,
    });
    // The jobs that start before it count as much as those that run: 10 + 4 + 8 = 22 of 20.
    expect(refusals([job(3, 4), job(4, 8)], [job(1, 10)], "normal").get(4)).toEqual({
      why: "memory",
      gb: 2,
    });
  });

  test("a job bigger than its lane waits for the lane to be empty, and one beside it waits for that job", () => {
    // The lane holds 20 GB: this one needs 25.
    expect(refusals([job(2, 25)], [job(1, 4)], "normal").get(2)).toEqual({
      why: "alone",
      big: "itself",
    });
    expect(refusals([job(2, 4)], [job(1, 25)], "normal").get(2)).toEqual({
      why: "alone",
      big: "another",
    });
    // One that starts before it counts as one that runs.
    expect(refusals([job(2, 25), job(3, 4)], [job(1, 4)], "normal").get(2)).toEqual({
      why: "alone",
      big: "itself",
    });
    // Alone in its lane it starts, as it always did.
    expect(refusals([job(2, 25)], [], "normal").size).toBe(0);
  });

  test("the machine is short of memory, or out of it", () => {
    expect(refusals([job(2, 4)], [job(1, 4)], "warning").get(2)).toEqual({
      why: "short of memory",
    });
    expect(refusals([job(2, 4)], [job(1, 4)], "critical").get(2)).toEqual({
      why: "out of memory",
    });
  });

  test("short of memory holds for two large jobs that run as for one", () => {
    expect(refusals([job(3, 4)], [job(1, 4), job(2, 4)], "warning").get(3)).toEqual({
      why: "short of memory",
    });
  });

  test("under pressure a job that does not fit anyway says why, and one the pressure alone holds says the pressure", () => {
    const said = (cost: number, running: Job[], pressure: Pressure) =>
      refusal(job(9, cost), running, machine(pressure));
    expect(said(18, [job(1, 4)], "warning")).toEqual({ why: "memory", gb: 2 });
    expect(said(4, [job(1, 4)], "warning")).toEqual({ why: "short of memory" });
    expect(said(25, [job(1, 4)], "warning")).toEqual({ why: "alone", big: "itself" });
    expect(said(18, [job(1, 4)], "critical")).toEqual({ why: "memory", gb: 2 });
    expect(said(4, [job(1, 0.2)], "critical")).toEqual({ why: "out of memory" });
  });

  test("refuses the very jobs it refused when the pressure was read first, and says it only of those the lane takes", () => {
    const COSTS = [0.1, 0.5, 1.5, 4, 12, 25];
    const PRESSURES: Pressure[] = ["normal", "warning", "critical"];
    const NARROW: Capacity = {
      ...CAPACITY,
      large: { memory: 10, jobs: 1 },
      small: { memory: 0.6, jobs: 1, each: 0.5 },
    };
    // Every set of up to three jobs beside which a job may ask.
    let sets: number[][] = [[]];
    for (let size = 0; size < 3; size++) {
      sets = [[], ...sets.flatMap((set) => COSTS.map((cost) => [...set, cost]))];
    }
    let renamed = 0;
    for (const capacity of [CAPACITY, NARROW]) {
      const of = (cost: number, id: number): Job => ({ id, cost, lane: laneOf(cost, capacity) });
      for (const costs of sets) {
        const taken = costs.map((cost, id) => of(cost, id));
        for (const cost of COSTS) {
          const asking = of(cost, taken.length);
          const booked = refusal(asking, taken, { capacity, pressure: "normal" });
          for (const pressure of PRESSURES) {
            const reason = refusal(asking, taken, { capacity, pressure });
            const refused = refusedPressureFirst(asking, taken, { capacity, pressure });
            expect(reason !== undefined).toBe(refused);
            expect(reason).toEqual(booked ?? (refused ? pressureReason(pressure) : undefined));
            if (booked && pressure !== "normal") renamed += 1;
          }
        }
      }
    }
    expect(renamed).toBeGreaterThan(0);
  });

  test("out of memory with nothing running: the second lane waits for the job that starts", () => {
    const waiting = [job(1, 4), job(2, 0.2)];
    const { starting, standings } = serve(waiting, [], machine("critical"));
    expect(starting.map((one) => one.id)).toEqual([1]);
    expect(standings).toEqual(new Map([[2, passed({ why: "out of memory" })]]));
  });

  test("a job that fits starts past the refused one, and the next that does not fit is refused for its own reason", () => {
    const waiting = [job(2, 12), job(3, 4), job(4, 8), job(5, 5)];
    const { starting, standings, heads } = serve(waiting, [job(1, 10)], machine("normal"));
    expect(starting.map((one) => one.id)).toEqual([3, 5]);
    expect(heads.map((one) => one.id)).toEqual([2]);
    expect(standings).toEqual(
      new Map<number, Standing>([
        [2, passed({ why: "memory", gb: 2 })],
        // Not the first one refused: nothing to say of who may pass it.
        [4, closing({ why: "memory", gb: 2 })],
      ]),
    );
  });

  test("a later job that closes the lane takes from the first one its time to be passed", () => {
    const tenGb = { ...CAPACITY, large: { ...CAPACITY.large, memory: 10 } };
    const waiting = [job(2, 8), job(3, 7, SPENT), job(4, 2)];
    const { starting, standings } = serve(waiting, [job(1, 4)], {
      capacity: tenGb,
      pressure: "normal",
    });
    expect(starting).toEqual([]);
    expect(standings).toEqual(
      new Map<number, Standing>([
        [2, closing({ why: "memory", gb: 2 })],
        [3, closing({ why: "memory", gb: 1 })],
        [4, { kind: "behind", head: 3, ahead: { why: "memory", gb: 1 } }],
      ]),
    );
  });

  test("the patience is ten minutes: one millisecond short of it a job passes, at it none does", () => {
    const startingPast = (refusedFor: number) =>
      serve([job(2, 12, { refusedFor }), job(3, 4)], [job(1, 10)], machine("normal"));
    expect(HEAD_PATIENCE).toBe(600_000);
    const short = startingPast(HEAD_PATIENCE - 1);
    expect(short.starting.map((one) => one.id)).toEqual([3]);
    expect(short.standings.get(2)).toEqual({
      kind: "refused",
      reason: { why: "memory", gb: 2 },
      passable: 1,
    });
    const spent = startingPast(HEAD_PATIENCE);
    expect(spent.starting).toEqual([]);
    expect(spent.standings).toEqual(
      new Map<number, Standing>([
        [2, closing({ why: "memory", gb: 2 })],
        [3, { kind: "behind", head: 2, ahead: { why: "memory", gb: 2 } }],
      ]),
    );
  });

  test("a priority job is never passed", () => {
    const waiting = [job(2, 12, { priority: true }), job(3, 4)];
    const { starting, standings } = serve(waiting, [job(1, 10)], machine("normal"));
    expect(starting).toEqual([]);
    expect(standings.get(2)).toEqual(closing({ why: "memory", gb: 2 }));
  });

  test("a job whose turn has spent its patience closes the lane though it is not the first refused", () => {
    const waiting = [job(2, 12), job(3, 11, SPENT), job(4, 4)];
    const { starting, standings } = serve(waiting, [job(1, 10)], machine("normal"));
    expect(starting).toEqual([]);
    expect(standings.get(4)).toEqual({ kind: "behind", head: 3, ahead: { why: "memory", gb: 1 } });
  });

  test("a job larger than its lane is passed while it may be, then the lane drains for it", () => {
    const huge = (refusedFor: number) => job(2, 25, { refusedFor });
    const early = serve([huge(0), job(3, 4)], [job(1, 4)], machine("normal"));
    expect(early.starting.map((one) => one.id)).toEqual([3]);
    const late = serve([huge(HEAD_PATIENCE), job(4, 4)], [job(3, 4)], machine("normal"));
    expect(late.starting).toEqual([]);
    const drained = serve([huge(HEAD_PATIENCE), job(4, 4)], [], machine("normal"));
    expect(drained.starting.map((one) => one.id)).toEqual([2]);
  });

  test("out of memory, a job that may be passed is passed by none", () => {
    const { starting, heads } = serve(
      [job(2, 12), job(3, 4), job(4, 0.2)],
      [job(1, 4)],
      machine("critical"),
    );
    expect(starting).toEqual([]);
    expect(heads.map((one) => one.id).sort()).toEqual([2, 4]);
  });

  test("a job that starts at the next turn has none", () => {
    expect(refusals([job(2, 4)], [job(1, 4)], "normal").size).toBe(0);
  });

  test("a job that fits beside what runs but not beside what starts before it is the head, the next is behind", () => {
    // A lane of 10 GB, A (5) runs, B (4) starts, C (3) lacks 2 GB beside both, D (2) waits for C.
    const ten: Machine = {
      capacity: { ...CAPACITY, large: { memory: 10, jobs: 4 } },
      pressure: "normal",
    };
    const waiting = [job(2, 4), job(3, 3, SPENT), job(4, 2)];
    const { starting, standings } = serve(waiting, [job(1, 5)], ten);
    expect(starting.map((one) => one.id)).toEqual([2]);
    expect(standings).toEqual(
      new Map<number, Standing>([
        [3, closing({ why: "memory", gb: 2 })],
        [4, { kind: "behind", head: 3, ahead: { why: "memory", gb: 2 } }],
      ]),
    );
  });

  test("out of memory: the first large job is the head and the one after it is behind", () => {
    // The oldest is a small job and starts, so the larges wait for it, in turn.
    const { starting, standings } = serve(
      [job(1, 0.2), job(2, 4, SPENT), job(3, 4)],
      [],
      machine("critical"),
    );
    expect(starting.map((one) => one.id)).toEqual([1]);
    expect(standings).toEqual(
      new Map<number, Standing>([
        [2, closing({ why: "out of memory" })],
        [3, { kind: "behind", head: 2, ahead: { why: "out of memory" } }],
      ]),
    );
  });

  test("each lane has its own head, and the jobs behind it carry its reason and not the other lane's", () => {
    // Small lane: two run, as many as it takes at once. Large lane: 10 of 20 GB run, the first waiting needs 12.
    const running = [job(20, 0.2), job(21, 0.2), job(1, 10)];
    const waiting = [
      job(2, 12, SPENT),
      job(3, 2),
      job(4, 2),
      job(10, 0.2, SPENT),
      job(11, 0.2),
      job(12, 0.2),
    ];
    const standings = standingsOf(waiting, running, "normal");
    const large: WaitReason = { why: "memory", gb: 2 };
    const small: WaitReason = { why: "at once", jobs: 2 };
    expect(standings).toEqual(
      new Map<number, Standing>([
        [2, closing(large)],
        [3, { kind: "behind", head: 2, ahead: large }],
        [4, { kind: "behind", head: 2, ahead: large }],
        [10, closing(small)],
        [11, { kind: "behind", head: 10, ahead: small }],
        [12, { kind: "behind", head: 10, ahead: small }],
      ]),
    );
  });

  test("a lane that starts every one of its jobs has no standing, whatever the other lane does", () => {
    const standings = standingsOf([job(2, 12), job(3, 0.2)], [job(1, 10)], "normal");
    expect([...standings.keys()]).toEqual([2]);
    expect(standingsOf([job(2, 4)], [job(1, 4)], "normal").size).toBe(0);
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
});

/**
 * Who is refused as `refusal` had it while it read the pressure before the booking, written again and not imported:
 * the order in which the two are said changes, and who starts must not.
 */
function refusedPressureFirst(job: Job, taken: Job[], { capacity, pressure }: Machine): boolean {
  const beside = pressure === "critical" ? taken : inLane(taken, job.lane);
  if (beside.length === 0) return false;
  if (pressure === "critical" || (pressure === "warning" && job.lane === "large")) return true;
  const { memory, jobs } = capacity[job.lane];
  if (job.cost > memory || beside.length >= jobs) return true;
  return beside.reduce((sum, other) => sum + other.cost, job.cost) > memory;
}

/**
 * The rules of the queue written again here and not imported, so that a change to `serve` is judged by
 * something that does not change with it: what starts, which jobs are refused and why, which is the first refused
 * of each lane, and which closes it. Only the order of a lane (`inOrder`, tested on its own) is shared.
 */
function reference(waiting: WaitingJob[], running: Job[], { capacity, pressure }: Machine) {
  const TEN_MINUTES = 10 * 60_000;
  const orders = LANES.map((lane) => ({ lane, order: inOrder(inLane(waiting, lane)) }));
  const first = (a: WaitingJob, b: WaitingJob) =>
    Number(b.priority) - Number(a.priority) || a.id - b.id;
  const starting = new Set<number>();
  const why = new Map<number, WaitReason>();
  /** What ran or started beside a job that was refused, as the rules counted it. */
  const besides = new Map<number, Job[]>();
  /** How long the first refused of each lane may still be passed, by its id. */
  const heads = new Map<number, number>();
  const closers = new Map<string, number>();
  const critical = pressure === "critical";
  const winner = orders
    .flatMap(({ order }) => order.slice(0, 1))
    .sort(first)
    .at(0);
  if (critical && running.length === 0 && winner) starting.add(winner.id);
  for (const { lane, order } of orders) {
    const taken = [...running];
    let headed = false;
    for (const one of order) {
      const beside = taken.filter((other) => other.lane === lane);
      const { memory, jobs } = capacity[lane];
      let reason: WaitReason | undefined;
      const together = beside.reduce((sum, other) => sum + other.cost, one.cost);
      if (beside.length >= jobs) reason = { why: "at once", jobs };
      else if (beside.length > 0 && together > memory)
        reason = { why: "memory", gb: together - memory };
      else if (critical) reason = starting.has(one.id) ? undefined : { why: "out of memory" };
      else if (beside.length > 0 && lane === "large" && pressure !== "normal")
        reason = { why: "short of memory" };
      if (!reason) {
        taken.push(one);
        starting.add(one.id);
        continue;
      }
      why.set(one.id, reason);
      besides.set(one.id, beside);
      const left = one.priority ? 0 : Math.max(0, TEN_MINUTES - (one.refusedFor ?? 0));
      if (!headed) heads.set(one.id, left);
      headed = true;
      if (left === 0) {
        closers.set(lane, one.id);
        break;
      }
    }
  }
  return { starting, why, besides, heads, closers };
}

/**
 * Who starts, who is refused and who is behind are three disjoint sets that cover the waiting jobs. The first
 * refused of a lane, and it alone, says how long it may be passed, while the lane is open; each job behind is in the lane of the one that
 * closed it, after it in the order of the lane, and names it and carries its reason.
 */
function expectStandings(
  waiting: WaitingJob[],
  { starting, standings, heads }: ReturnType<typeof serve<WaitingJob>>,
  expected: ReturnType<typeof reference>,
) {
  const of = (kind: Standing["kind"]) =>
    [...standings].flatMap(([id, standing]) => (standing.kind === kind ? [id] : []));
  const ascending = (a: number, b: number) => a - b;
  const everyone = [...starting.map((one) => one.id), ...of("refused"), ...of("behind")];
  expect(everyone.sort(ascending)).toEqual(waiting.map((one) => one.id).sort(ascending));
  expect(of("refused").sort(ascending)).toEqual([...expected.why.keys()].sort(ascending));
  expect(heads.map((one) => one.id).sort(ascending)).toEqual(
    [...expected.heads.keys()].sort(ascending),
  );
  for (const [id, standing] of standings) {
    const job = waiting.find((one) => one.id === id);
    if (!job) throw new Error(`job ${id} has a standing and does not wait`);
    if (standing.kind === "refused") {
      const open = !expected.closers.has(job.lane);
      expect(standing.passable).toBe(open ? expected.heads.get(id) : undefined);
      continue;
    }
    const closer = expected.closers.get(job.lane);
    if (closer === undefined) throw new Error(`job ${id} is behind and its lane is not closed`);
    expect(standing.head).toBe(closer);
    const ahead = standings.get(closer);
    if (ahead?.kind !== "refused") throw new Error(`job ${closer} closes its lane, not refused`);
    expect(standing.ahead).toEqual(ahead.reason);
    const order = inOrder(inLane(waiting, job.lane)).map((one) => one.id);
    expect(order.indexOf(closer)).toBeLessThan(order.indexOf(id));
  }
}

describe("serve against the rules written again", () => {
  test("starts the same jobs, and refuses the same ones for the same reasons", () => {
    let seed = 20_261_219;
    const next = () => {
      seed = (Math.imul(seed, 1_103_515_245) + 12_345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const pick = <T>(list: readonly T[]) => at(list, Math.floor(next() * list.length));
    const cases = 20_000;
    for (let attempt = 0; attempt < cases; attempt++) {
      const capacity: Capacity = {
        large: { memory: pick([4, 10, 20, 37.5]), jobs: pick([1, 2, 3, 4]) },
        small: { memory: pick([1, 2.4, 3, 6]), jobs: pick([1, 2, 4, 10]), each: 1.5 },
        threads: 2,
        workers: 1,
      };
      const machine: Machine = { capacity, pressure: pick(["normal", "warning", "critical"]) };
      let id = 1;
      const make = (): Job => {
        const cost = pick([0.1, 0.5, 1.5, 2, 4, 7, 12, 25]);
        return { id: id++, cost, lane: laneOf(cost, capacity) };
      };
      const running = Array.from({ length: Math.floor(next() * 5) }, make);
      const waiting = Array.from(
        { length: Math.floor(next() * 9) },
        (): WaitingJob => ({
          ...make(),
          session: pick([1, 2, 3, 4]),
          priority: next() < 0.15,
          servedAt: Math.floor(next() * 100),
          refusedFor: pick([null, 0, HEAD_PATIENCE - 1, HEAD_PATIENCE, 2 * HEAD_PATIENCE]),
        }),
      );
      const expected = reference(waiting, running, machine);
      const service = serve(waiting, running, machine);
      const { starting, standings } = service;
      expect(new Set(starting.map((one) => one.id))).toEqual(expected.starting);
      expectStandings(waiting, service, expected);
      for (const lane of LANES) {
        const started = inLane(starting, lane).map((one) => one.id);
        const order = inOrder(inLane(waiting, lane)).map((one) => one.id);
        expect(started).toEqual(order.filter((id) => started.includes(id)));
        const booked = [...inLane(running, lane), ...inLane(starting, lane)];
        if (started.length > 0 && booked.length > 1) {
          const together = booked.reduce((sum, one) => sum + one.cost, 0);
          expect(together).toBeLessThanOrEqual(capacity[lane].memory);
        }
      }
      for (const [id, standing] of standings) {
        if (standing.kind !== "refused") continue;
        const job = waiting.find((one) => one.id === id);
        if (!job) throw new Error(`job ${id} has a standing and does not wait`);
        const reason = standing.reason;
        const main = expected.why.get(job.id);
        if (!main) throw new Error(`job ${job.id} waits, and the rules as they were let it start`);
        // "alone" says in words what the rule as it was says with a figure: a job beside others that needs more
        // than its lane holds, or beside one that does, lacks memory or a place in it, and says so only then.
        // Every other reason is the same.
        if (main.why === "memory" || main.why === "at once") {
          const { memory } = capacity[job.lane];
          const beside = expected.besides.get(job.id) ?? [];
          if (job.cost > memory) expect(reason).toEqual({ why: "alone", big: "itself" });
          else if (beside.some((other) => other.cost > memory))
            expect(reason).toEqual({ why: "alone", big: "another" });
          else expect(reason).toEqual(main);
        } else expect(reason).toEqual(main);
      }
    }
  });
});
