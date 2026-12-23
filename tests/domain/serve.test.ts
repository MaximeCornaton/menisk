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
  serve,
  type WaitingJob,
  type WaitReason,
} from "../../src/domain/queue.ts";
import { at } from "../support.ts";

const CAPACITY: Capacity = {
  memory: 32,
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

  test("a job bigger than its lane waits for the lane to be empty, and one beside it waits for that job", () => {
    // The lane holds 20 GB: this one needs 25.
    expect(reasons([job(2, 25)], [job(1, 4)], "normal").get(2)).toEqual({
      why: "alone",
      big: "itself",
    });
    expect(reasons([job(2, 4)], [job(1, 25)], "normal").get(2)).toEqual({
      why: "alone",
      big: "another",
    });
    // One that starts before it counts as one that runs.
    expect(reasons([job(2, 25), job(3, 4)], [job(1, 4)], "normal").get(2)).toEqual({
      why: "alone",
      big: "itself",
    });
    // Alone in its lane it starts, as it always did.
    expect(reasons([job(2, 25)], [], "normal").size).toBe(0);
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
        memory: 32,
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
      const { starting, blocked } = serve(waiting, running, machine);
      expect(new Set(starting.map((one) => one.id))).toEqual(expected.starting);
      expect(new Set([...blocked.values()].map((one) => one.job.id))).toEqual(
        new Set(expected.why.keys()),
      );
      for (const { job, reason } of blocked.values()) {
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
