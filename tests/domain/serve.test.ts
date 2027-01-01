import { describe, expect, test } from "bun:test";
import { capacityOf, SHARE_BOOKED_WHEN_SHORT } from "../../src/domain/machine.ts";
import { MODES } from "../../src/domain/mode.ts";
import {
  HEAD_PATIENCE,
  inOrder,
  type Machine,
  type Pressure,
  type RunningJob,
  refusal,
  roomOf,
  type Standing,
  serve,
  type WaitingJob,
  type WaitReason,
} from "../../src/domain/queue.ts";
import { MINUTE } from "../../src/domain/units.ts";
import { at } from "../support.ts";

const HARDWARE = { memory: 30, cores: 3 };
const CAPACITY = { memory: 20, jobs: 3, queueFrom: 1, workers: 1 };
/** GB booked at once on this machine while it is short of memory. */
const SHORT = SHARE_BOOKED_WHEN_SHORT * HARDWARE.memory;

const job = (id: number, cost: number, given: Partial<WaitingJob> = {}): WaitingJob => ({
  id,
  cost,
  session: id,
  priority: false,
  servedAt: id,
  refusedFor: null,
  ...given,
});
/** One that has run long before any job was owed. */
const runs = (id: number, cost: number, ran = 2 * HEAD_PATIENCE): RunningJob => ({ id, cost, ran });
/** A job whose patience has just run out. */
const SPENT = { refusedFor: HEAD_PATIENCE };
/** The standing of the first job that is refused, while it has its whole patience. */
const passed = (reason: WaitReason): Standing => ({
  kind: "refused",
  reason,
  passable: HEAD_PATIENCE,
});
const machine = (pressure: Pressure = "normal"): Machine => ({
  hardware: HARDWARE,
  capacity: CAPACITY,
  pressure,
});
const ids = (jobs: readonly { id: number }[]) => jobs.map((one) => one.id);

const standingsOf = (waiting: WaitingJob[], running: RunningJob[], pressure: Pressure) =>
  serve(waiting, running, machine(pressure)).standings;

/** The reason of each refused job, by job id. */
const refusals = (waiting: WaitingJob[], running: RunningJob[], pressure: Pressure) =>
  new Map(
    [...standingsOf(waiting, running, pressure)].flatMap(([id, standing]) =>
      standing.kind === "refused" ? [[id, standing.reason] as const] : [],
    ),
  );

describe("why a job waits", () => {
  test("the machine runs as many jobs as it takes at once", () => {
    const running = [runs(1, 4), runs(2, 4), runs(3, 4)];
    expect(refusals([job(4, 4)], running, "normal").get(4)).toEqual({ why: "at once", jobs: 3 });
  });

  test("the queue lacks memory, and by how much: what it holds beside the job, less the budget", () => {
    expect(refusals([job(2, 12)], [runs(1, 10)], "normal").get(2)).toEqual({
      why: "memory",
      gb: 2,
    });
    // The jobs that start before it count as much as those that run: 10 + 4 + 8 = 22 of 20.
    expect(refusals([job(3, 4), job(4, 8)], [runs(1, 10)], "normal").get(4)).toEqual({
      why: "memory",
      gb: 2,
    });
  });

  test("a job bigger than the budget waits for an empty queue, and one beside it waits for that job", () => {
    expect(refusals([job(2, 25)], [runs(1, 4)], "normal").get(2)).toEqual({
      why: "alone",
      big: "itself",
    });
    expect(refusals([job(2, 4)], [runs(1, 25)], "normal").get(2)).toEqual({
      why: "alone",
      big: "another",
    });
    // Alone it starts.
    expect(refusals([job(2, 25)], [], "normal").size).toBe(0);
  });

  test("the machine is short of memory, or out of it", () => {
    const over = SHORT - 1;
    expect(refusals([job(2, 2)], [runs(1, over)], "warning").get(2)).toEqual({
      why: "short of memory",
      room: SHORT,
    });
    expect(refusals([job(2, 1)], [runs(1, over)], "warning").size).toBe(0);
    expect(refusals([job(2, 1)], [runs(1, 1)], "critical").get(2)).toEqual({
      why: "out of memory",
    });
  });

  test("under pressure the memory a job lacks is never counted against a room that is not in force: the pressure is said", () => {
    const said = (cost: number, running: RunningJob[], pressure: Pressure) =>
      refusal(job(9, cost), running, machine(pressure));
    const short = { why: "short of memory", room: SHORT } as const;
    expect(said(18, [runs(1, 4)], "normal")).toEqual({ why: "memory", gb: 2 });
    expect(said(18, [runs(1, 4)], "warning")).toEqual(short);
    expect(said(SHORT - 3, [runs(1, 4)], "warning")).toEqual(short);
    expect(said(25, [runs(1, 4)], "warning")).toEqual({ why: "alone", big: "itself" });
    expect(said(18, [runs(1, 4)], "critical")).toEqual({ why: "out of memory" });
    expect(said(4, [runs(1, 0.2)], "critical")).toEqual({ why: "out of memory" });
  });

  test("out of memory with nothing running: one job starts", () => {
    const { starting, standings } = serve([job(1, 4), job(2, 0.2)], [], machine("critical"));
    expect(ids(starting)).toEqual([1]);
    expect(standings).toEqual(new Map([[2, passed({ why: "out of memory" })]]));
  });

  test("a job that fits starts past the refused one, and only the first refused says how long it is passed", () => {
    const waiting = [job(2, 12), job(3, 4), job(4, 8), job(5, 5)];
    const { starting, standings, dated } = serve(waiting, [runs(1, 10)], machine());
    expect(ids(starting)).toEqual([3, 5]);
    expect(ids(dated)).toEqual([2]);
    expect(standings).toEqual(
      new Map<number, Standing>([
        [2, passed({ why: "memory", gb: 2 })],
        [4, { kind: "refused", reason: { why: "memory", gb: 2 } }],
      ]),
    );
  });

  test("the patience is ten minutes: at it, what starts must leave the owed job its room", () => {
    const pass = (refusedFor: number) =>
      serve([job(2, 12, { refusedFor }), job(3, 9)], [runs(1, 10)], machine());
    expect(HEAD_PATIENCE).toBe(600_000);
    expect(ids(pass(HEAD_PATIENCE - 1).starting)).toEqual([3]);
    expect(pass(HEAD_PATIENCE - 1).standings.get(2)).toMatchObject({ passable: 1 });
    expect(pass(HEAD_PATIENCE).starting).toEqual([]);
    expect(pass(HEAD_PATIENCE).standings).toEqual(
      new Map<number, Standing>([
        [2, { kind: "refused", reason: { why: "memory", gb: 2 }, passable: 0 }],
        [3, { kind: "behind", owed: 2, ahead: { why: "memory", gb: 2 } }],
      ]),
    );
  });

  test("a priority job is passed only by what leaves it room", () => {
    const owed = job(2, 12, { priority: true });
    expect(ids(serve([owed, job(3, 9)], [runs(1, 10)], machine()).starting)).toEqual([]);
    expect(ids(serve([owed, job(3, 4)], [runs(1, 10)], machine()).starting)).toEqual([3]);
  });

  test("what started since a job is owed counts beside it, what started before does not", () => {
    const owed = job(2, 12, { refusedFor: HEAD_PATIENCE + MINUTE });
    const beside = (ran: number) =>
      ids(serve([owed, job(3, 4)], [runs(1, 5, ran), runs(4, 5)], machine()).starting);
    // 12 + 4 fits beside nothing, and not beside the 5 GB that started since.
    expect(beside(MINUTE + 1)).toEqual([3]);
    expect(beside(MINUTE)).toEqual([]);
  });

  test("every owed job ahead keeps its room, not only the first", () => {
    const tenGb = { ...machine(), capacity: { ...CAPACITY, memory: 10, jobs: 6 } };
    const waiting = [job(2, 6, SPENT), job(3, 8, SPENT), job(4, 5), job(5, 4)];
    const { starting, standings } = serve(waiting, [runs(1, 5)], tenGb);
    // 4 and 5 both fit now. 4 leaves 2 no room. 5 leaves room to 2, and none to 3.
    expect(starting).toEqual([]);
    expect(standings.get(4)).toEqual({ kind: "behind", owed: 2, ahead: { why: "memory", gb: 1 } });
    expect(standings.get(5)).toEqual({ kind: "behind", owed: 3, ahead: { why: "memory", gb: 3 } });
  });

  test("beside nothing a job always fits", () => {
    expect(refusal(job(1, 99), [], machine())).toBeUndefined();
    expect(refusal(job(1, 99), [], machine("critical"))).toBeUndefined();
  });

  test("the priority job takes the only place of a machine out of memory", () => {
    const waiting = [job(1, 0.2), job(2, 4, { priority: true })];
    expect(ids(serve(waiting, [], machine("critical")).starting)).toEqual([2]);
  });
});

const TEN_MINUTES = 10 * 60_000;

/**
 * The rules of the queue written again here and not imported, so that a change to `serve` is judged by
 * something that does not change with it: what starts, which jobs are refused and why, which are held behind
 * an owed one, and which is the first refused. Only the order (`inOrder`, tested on its own) is shared.
 */
function reference(
  waiting: WaitingJob[],
  running: RunningJob[],
  { hardware, capacity: { memory, jobs }, pressure }: Machine,
) {
  const together = (list: { cost: number }[]) => list.reduce((sum, one) => sum + one.cost, 0);
  const room =
    pressure === "normal"
      ? memory
      : pressure === "warning"
        ? Math.min(memory, SHARE_BOOKED_WHEN_SHORT * hardware.memory)
        : 0;
  const misfit = (one: WaitingJob, beside: RunningJob[]): WaitReason | undefined => {
    if (beside.length === 0) return undefined;
    const sum = together(beside) + one.cost;
    if (one.cost > memory) return { why: "alone", big: "itself" };
    if (beside.some((other) => other.cost > memory)) return { why: "alone", big: "another" };
    if (beside.length >= jobs) return { why: "at once", jobs };
    if (sum <= room) return undefined;
    if (pressure === "normal") return { why: "memory", gb: sum - memory };
    return pressure === "critical" ? { why: "out of memory" } : { why: "short of memory", room };
  };
  const taken = [...running];
  const starting: number[] = [];
  const standings = new Map<number, Standing>();
  const owed: { one: WaitingJob; since: number; behind: Standing }[] = [];
  for (const one of inOrder(waiting)) {
    const reason = misfit(one, taken);
    const now = { id: one.id, cost: one.cost, ran: 0 };
    const wronged = owed.find(
      ({ one: first, since }) =>
        misfit(first, [...taken.filter((other) => other.ran <= since), now]) !== undefined,
    );
    if (!reason && !wronged) {
      taken.push(now);
      starting.push(one.id);
      continue;
    }
    const left = (one.priority ? 0 : TEN_MINUTES) - (one.refusedFor ?? 0);
    const behind: Standing =
      !reason && wronged
        ? wronged.behind
        : { kind: "behind", owed: one.id, ahead: reason ?? { why: "out of memory" } };
    if (!reason) standings.set(one.id, behind);
    else {
      const first = standings.size === 0;
      standings.set(one.id, {
        kind: "refused",
        reason,
        ...(first ? { passable: Math.max(0, left) } : {}),
      });
    }
    if (left <= 0) owed.push({ one, since: -left, behind });
  }
  return { starting, standings };
}

describe("serve on random queues and machines", () => {
  let seed = 20_261_219;
  const next = () => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const pick = <T>(list: readonly T[]) => at(list, Math.floor(next() * list.length));
  const anyMachine = (): Machine => {
    const hardware = { memory: pick([4, 8, 16, 64]), cores: pick([1, 2, 4, 10]) };
    const capacity = capacityOf(hardware, pick(MODES));
    return { hardware, capacity, pressure: pick(["normal", "warning", "critical"]) };
  };
  const queueOn = ({ capacity }: Machine) => {
    let id = 0;
    const cost = () => capacity.memory * pick([0.02, 0.1, 0.2, 0.4, 0.45, 0.6, 1, 1.2]);
    const running = Array.from({ length: Math.floor(next() * 5) }, () =>
      runs(++id, cost(), pick([0, MINUTE, 5 * MINUTE, 30 * MINUTE])),
    );
    const patience = [
      null,
      0,
      HEAD_PATIENCE - 1,
      HEAD_PATIENCE,
      HEAD_PATIENCE + MINUTE,
      4 * HEAD_PATIENCE,
    ];
    const waiting = Array.from({ length: Math.floor(next() * 9) }, () =>
      job(++id, cost(), {
        session: pick([1, 2, 3, 4]),
        priority: next() < 0.15,
        servedAt: Math.floor(next() * 100),
        refusedFor: pick(patience),
      }),
    );
    return { running, waiting };
  };

  test("never books more than the room when one starts beside another, nor more jobs than places", () => {
    let together = 0;
    for (let attempt = 0; attempt < 20_000; attempt++) {
      const judged = anyMachine();
      const { running, waiting } = queueOn(judged);
      const { starting } = serve(waiting, running, judged);
      const booked = [...running, ...starting];
      if (starting.length === 0 || booked.length === 1) continue;
      together++;
      const sum = booked.reduce((total, one) => total + one.cost, 0);
      expect(sum).toBeLessThanOrEqual(roomOf(judged));
      expect(booked.length).toBeLessThanOrEqual(judged.capacity.jobs);
    }
    expect(together).toBeGreaterThan(1000);
  });

  test("starts what the rules written again start, and holds the others for the same reasons", () => {
    let behind = 0;
    for (let attempt = 0; attempt < 20_000; attempt++) {
      const judged = anyMachine();
      const { running, waiting } = queueOn(judged);
      const expected = reference(waiting, running, judged);
      const { starting, standings, dated } = serve(waiting, running, judged);
      expect(ids(starting)).toEqual(expected.starting);
      expect(standings).toEqual(expected.standings);
      const held = inOrder(waiting).filter(({ id }) => expected.standings.has(id));
      const isOwed = (one: WaitingJob) => one.priority || (one.refusedFor ?? 0) >= TEN_MINUTES;
      expect(ids(dated)).toEqual(ids(held.filter((one, at) => at === 0 || isOwed(one))));
      behind += [...standings.values()].filter((one) => one.kind === "behind").length;
    }
    expect(behind).toBeGreaterThan(1000);
  });
});
