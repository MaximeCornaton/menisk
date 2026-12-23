import { describe, expect, test } from "bun:test";
import type { Capacity } from "../../src/domain/machine.ts";
import {
  inLane,
  inOrder,
  type Job,
  LANES,
  laneOf,
  type Machine,
  type Pressure,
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
  queuedAt: id,
  servedAt: null,
  ...given,
});
const machine = (pressure: Pressure): Machine => ({ capacity: CAPACITY, pressure });

const standingsOf = (waiting: WaitingJob[], running: Job[], pressure: Pressure) =>
  serve(waiting, running, machine(pressure)).standings;

/** The reason of each head, by job id. */
const headReasons = (waiting: WaitingJob[], running: Job[], pressure: Pressure) =>
  new Map(
    [...standingsOf(waiting, running, pressure)].flatMap(([id, standing]) =>
      standing.kind === "head" ? [[id, standing.reason] as const] : [],
    ),
  );

describe("why a job waits", () => {
  test("the lane holds as many jobs as it takes at once", () => {
    const running = [job(1, 4), job(2, 4), job(3, 4)];
    expect(headReasons([job(4, 4)], running, "normal").get(4)).toEqual({ why: "at once", jobs: 3 });
  });

  test("the lane lacks memory, and by how much: what it holds beside the job, less its budget", () => {
    expect(headReasons([job(2, 12)], [job(1, 10)], "normal").get(2)).toEqual({
      why: "memory",
      gb: 2,
    });
    // The jobs that start before it count as much as those that run: 10 + 4 + 8 = 22 of 20.
    expect(headReasons([job(3, 4), job(4, 8)], [job(1, 10)], "normal").get(4)).toEqual({
      why: "memory",
      gb: 2,
    });
  });

  test("a job bigger than its lane waits for the lane to be empty, and one beside it waits for that job", () => {
    // The lane holds 20 GB: this one needs 25.
    expect(headReasons([job(2, 25)], [job(1, 4)], "normal").get(2)).toEqual({
      why: "alone",
      big: "itself",
    });
    expect(headReasons([job(2, 4)], [job(1, 25)], "normal").get(2)).toEqual({
      why: "alone",
      big: "another",
    });
    // One that starts before it counts as one that runs.
    expect(headReasons([job(2, 25), job(3, 4)], [job(1, 4)], "normal").get(2)).toEqual({
      why: "alone",
      big: "itself",
    });
    // Alone in its lane it starts, as it always did.
    expect(headReasons([job(2, 25)], [], "normal").size).toBe(0);
  });

  test("the machine is short of memory, or out of it", () => {
    expect(headReasons([job(2, 4)], [job(1, 4)], "warning").get(2)).toEqual({
      why: "short of memory",
    });
    expect(headReasons([job(2, 4)], [job(1, 4)], "critical").get(2)).toEqual({
      why: "out of memory",
    });
  });

  test("short of memory holds for two large jobs that run as for one", () => {
    expect(headReasons([job(3, 4)], [job(1, 4), job(2, 4)], "warning").get(3)).toEqual({
      why: "short of memory",
    });
  });

  test("out of memory with nothing running: the second lane waits for the job that starts", () => {
    const waiting = [job(1, 4), job(2, 0.2)];
    const { starting, standings } = serve(waiting, [], machine("critical"));
    expect(starting.map((one) => one.id)).toEqual([1]);
    expect(standings).toEqual(new Map([[2, { kind: "head", reason: { why: "out of memory" } }]]));
  });

  test("only the first job a lane leaves is a head, the others of the lane are behind it", () => {
    const standings = standingsOf([job(2, 12), job(3, 4)], [job(1, 10)], "normal");
    expect([...headReasons([job(2, 12), job(3, 4)], [job(1, 10)], "normal").keys()]).toEqual([2]);
    expect(standings.get(3)).toEqual({ kind: "behind", head: 2, ahead: { why: "memory", gb: 2 } });
  });

  test("a job that starts at the next turn has none", () => {
    expect(headReasons([job(2, 4)], [job(1, 4)], "normal").size).toBe(0);
  });

  test("a job that fits beside what runs but not beside what starts before it is the head, the next is behind", () => {
    // A lane of 10 GB, A (5) runs, B (4) starts, C (3) lacks 2 GB beside both, D (2) waits for C.
    const ten: Machine = {
      capacity: { ...CAPACITY, large: { memory: 10, jobs: 4 } },
      pressure: "normal",
    };
    const { starting, standings } = serve([job(2, 4), job(3, 3), job(4, 2)], [job(1, 5)], ten);
    expect(starting.map((one) => one.id)).toEqual([2]);
    expect(standings).toEqual(
      new Map<number, Standing>([
        [3, { kind: "head", reason: { why: "memory", gb: 2 } }],
        [4, { kind: "behind", head: 3, ahead: { why: "memory", gb: 2 } }],
      ]),
    );
  });

  test("out of memory: the first large job is the head and the one after it is behind", () => {
    // The oldest is a small job and starts, so the larges wait for it, in turn.
    const { starting, standings } = serve(
      [job(1, 0.2), job(2, 4), job(3, 4)],
      [],
      machine("critical"),
    );
    expect(starting.map((one) => one.id)).toEqual([1]);
    expect(standings).toEqual(
      new Map<number, Standing>([
        [2, { kind: "head", reason: { why: "out of memory" } }],
        [3, { kind: "behind", head: 2, ahead: { why: "out of memory" } }],
      ]),
    );
  });

  test("each lane has its own head, and the jobs behind it carry its reason and not the other lane's", () => {
    // Small lane: two run, as many as it takes at once. Large lane: 10 of 20 GB run, the first waiting needs 12.
    const running = [job(20, 0.2), job(21, 0.2), job(1, 10)];
    const waiting = [job(2, 12), job(3, 2), job(4, 2), job(10, 0.2), job(11, 0.2), job(12, 0.2)];
    const standings = standingsOf(waiting, running, "normal");
    const large: WaitReason = { why: "memory", gb: 2 };
    const small: WaitReason = { why: "at once", jobs: 2 };
    expect(standings).toEqual(
      new Map<number, Standing>([
        [2, { kind: "head", reason: large }],
        [3, { kind: "behind", head: 2, ahead: large }],
        [4, { kind: "behind", head: 2, ahead: large }],
        [10, { kind: "head", reason: small }],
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
 * The rules of the queue as they were before `serve` existed, written again here and not imported, so
 * that a change to `serve` is judged by something that does not change with it: what starts, and for the first
 * job each lane leaves, why. Only the order of a lane (`inOrder`, tested on its own) is shared.
 */
function reference(waiting: WaitingJob[], running: Job[], { capacity, pressure }: Machine) {
  const orders = LANES.map((lane) => ({ lane, order: inOrder(inLane(waiting, lane)) }));
  const first = (a: WaitingJob, b: WaitingJob) =>
    Number(b.priority) - Number(a.priority) || a.id - b.id;
  const starting = new Set<number>();
  const why = new Map<number, WaitReason>();
  /** What ran or started beside the job that was refused, as the rules counted it. */
  const besides = new Map<number, Job[]>();
  if (pressure === "critical") {
    const winner = orders
      .flatMap(({ order }) => order.slice(0, 1))
      .sort(first)
      .at(0);
    if (running.length === 0 && winner) starting.add(winner.id);
    for (const { order } of orders) {
      const left = order.find((one) => !starting.has(one.id));
      if (left) why.set(left.id, { why: "out of memory" });
    }
    return { starting, why, besides };
  }
  for (const { lane, order } of orders) {
    const taken = [...running];
    for (const one of order) {
      const beside = taken.filter((other) => other.lane === lane);
      const { memory, jobs } = capacity[lane];
      let reason: WaitReason | undefined;
      if (beside.length === 0) reason = undefined;
      else if (lane === "large" && pressure !== "normal") reason = { why: "short of memory" };
      else if (beside.length >= jobs) reason = { why: "at once", jobs };
      else {
        const together = beside.reduce((sum, other) => sum + other.cost, one.cost);
        reason = together > memory ? { why: "memory", gb: together - memory } : undefined;
      }
      if (reason) {
        why.set(one.id, reason);
        besides.set(one.id, beside);
        break;
      }
      taken.push(one);
      starting.add(one.id);
    }
  }
  return { starting, why, besides };
}

/**
 * Who starts, who heads a lane and who is behind a head are three disjoint sets that cover the waiting jobs. The
 * heads are the jobs the rules as they were refused first, one for a lane at most. Each job behind is in the lane of
 * its head, after it in the order of the lane, and names that head and carries its reason.
 */
function expectPartition(
  waiting: WaitingJob[],
  starting: WaitingJob[],
  standings: Map<number, Standing>,
  refusedFirst: Map<number, WaitReason>,
) {
  const heads = [...standings].flatMap(([id, standing]) => (standing.kind === "head" ? [id] : []));
  const behind = [...standings].flatMap(([id, standing]) =>
    standing.kind === "behind" ? [id] : [],
  );
  const everyone = [...starting.map((one) => one.id), ...heads, ...behind];
  const ascending = (a: number, b: number) => a - b;
  expect(everyone.sort(ascending)).toEqual(waiting.map((one) => one.id).sort(ascending));
  expect(new Set(heads)).toEqual(new Set(refusedFirst.keys()));
  for (const lane of LANES) {
    expect(
      heads.filter((id) => waiting.find((one) => one.id === id)?.lane === lane).length,
    ).toBeLessThanOrEqual(1);
  }
  for (const id of behind) {
    const job = waiting.find((one) => one.id === id);
    const standing = standings.get(id);
    if (!job || standing?.kind !== "behind") throw new Error(`job ${id} is not a job behind`);
    const order = inOrder(inLane(waiting, job.lane)).map((one) => one.id);
    const head = order.find((one) => heads.includes(one));
    if (head === undefined) throw new Error(`job ${id} is behind and its lane has no head`);
    const ahead = standings.get(head);
    if (ahead?.kind !== "head") throw new Error(`job ${head} heads its lane and is not a head`);
    expect(order.indexOf(head)).toBeLessThan(order.indexOf(id));
    expect(waiting.find((one) => one.id === standing.head)?.lane).toBe(job.lane);
    expect(standing.head).toBe(head);
    expect(standing.ahead).toEqual(ahead.reason);
  }
}

describe("serve against the rules written again", () => {
  test("starts the same jobs, and names the same first job of each lane with the same reason", () => {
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
          queuedAt: Math.floor(next() * 100),
          servedAt: next() < 0.5 ? null : Math.floor(next() * 100),
        }),
      );
      const expected = reference(waiting, running, machine);
      const { starting, standings } = serve(waiting, running, machine);
      expect(new Set(starting.map((one) => one.id))).toEqual(expected.starting);
      expectPartition(waiting, starting, standings, expected.why);
      for (const [id, standing] of standings) {
        if (standing.kind !== "head") continue;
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
