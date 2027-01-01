import { describe, expect, test } from "bun:test";
import {
  type Asker,
  changesNothing,
  decide,
  type Snapshot,
  vacantSince,
} from "../../src/domain/decide.ts";
import type { Alive } from "../../src/domain/end-of-place.ts";
import { type Machine, type Served, TURN_KEPT } from "../../src/domain/queue.ts";
import { type HeldRefusal, refusalId } from "../../src/domain/refusal.ts";
import { HOUR } from "../../src/domain/units.ts";
import { machineAt } from "./machines.ts";

const MACHINE = machineAt();
/** Two of these never run together on `MACHINE`. */
const HEAVY = MACHINE.capacity.memory * 0.7;

const NOW = { wall: 1_800_000_000_000, awake: 100_000_000 };
/** The date of a session that waits, unless said: a while ago, so that it is never taken for now. */
const ARRIVED = NOW.wall - 5_000;

type Waiting = Snapshot["waiting"][number];
type Running = Snapshot["running"][number];

const job = (id: number, given: Partial<Waiting> = {}): Waiting => ({
  id,
  pid: 1_000 + id,
  commandId: `command ${id}`,
  content: null,
  startedAt: null,
  startedAwake: null,
  timeout: 1,
  cost: HEAVY,
  session: id,
  priority: false,
  servedAt: ARRIVED,
  refusedFor: null,
  ...given,
});

const started = (id: number, given: Partial<Running> = {}): Running => ({
  ...job(id),
  startedAt: NOW.wall,
  startedAwake: NOW.awake,
  ran: 0,
  ...given,
});

interface Looked {
  asker: Asker;
  waiting?: Waiting[];
  running?: Running[];
  /** Ids whose run and command are gone. */
  gone?: number[];
  /** By id, what is read of a job beyond that. */
  read?: Record<number, Partial<Alive>>;
  /** The sessions whose date is not written yet. */
  undated?: number[];
  /** The refusals that are written down. */
  refused?: HeldRefusal[];
}

const served = (session: number, at: number): Served => ({ session, at });

function look({
  asker,
  waiting = [],
  running = [],
  gone = [],
  read = {},
  undated = [],
  refused = [],
}: Looked): Snapshot {
  const alive = new Map(
    [...waiting, ...running].map(({ id }) => [
      id,
      { wrapper: !gone.includes(id), command: false, contained: false, ...read[id] },
    ]),
  );
  const due = undated.map((session) => served(session, ARRIVED));
  const refusals = new Map(refused.map((one) => [refusalId(one), one]));
  return { asker, waiting, running, due, refusals, alive };
}

const verdictOf = (looked: Looked) => decide(look(looked), MACHINE, NOW);
const waitingFor = (id: number, vacantFor = 0): Asker => ({ kind: "waiting", id, vacantFor });
const arriving = (given: Partial<Extract<Asker, { kind: "arriving" }>> = {}): Asker => ({
  kind: "arriving",
  parent: { id: undefined, runs: false },
  content: null,
  passed: false,
  ...given,
});

describe("a job that arrives", () => {
  test("whose pass is kept is told so, and changes nothing", () => {
    const { changes, told } = verdictOf({ asker: arriving({ content: "a", passed: true }) });
    expect(told).toEqual({ outcome: "passed" });
    expect(changesNothing(changes)).toBeTrue();
  });

  test.each([
    ["the row of a job that runs", { id: 1, runs: false }],
    ["a `menisk run` that lives, whatever the queue holds", { id: undefined, runs: true }],
  ])("started by %s goes inside it, and changes nothing", (_, parent) => {
    const { changes, told } = verdictOf({ asker: arriving({ parent }), running: [started(1)] });
    expect(told).toEqual({ outcome: "inside" });
    expect(changesNothing(changes)).toBeTrue();
  });

  test("started by a job whose place has ended is a job as any other", () => {
    const { told } = verdictOf({
      asker: arriving({ parent: { id: 1, runs: false } }),
      running: [started(1)],
      gone: [1],
    });
    expect(told).toEqual({ outcome: "enters" });
  });

  // A row that waits holds no place, so it has none to share.
  test("started by a job whose row only waits is a job as any other", () => {
    const { told } = verdictOf({
      asker: arriving({ parent: { id: 1, runs: false } }),
      waiting: [job(1)],
    });
    expect(told).toEqual({ outcome: "enters" });
  });

  test.each([
    ["waits", { waiting: [job(1, { content: "a" })] }],
    ["runs", { running: [started(1, { content: "a" })] }],
  ])("behind the same check that %s follows it, and changes nothing", (_, queue) => {
    const { changes, told } = verdictOf({ asker: arriving({ content: "a" }), ...queue });
    expect(told).toEqual({ outcome: "follows", pid: 1_001 });
    expect(changesNothing(changes)).toBeTrue();
  });

  test.each<[string, Partial<Alive>]>([
    ["died with its command still running", { wrapper: false, command: true }],
    ["wrote a stop of itself", { stop: { asked: NOW, killDue: null } }],
  ])("does not follow a run that %s: it enters, and the place stays", (_, read) => {
    const { changes, told } = verdictOf({
      asker: arriving({ content: "a" }),
      running: [started(1, { content: "a" })],
      read: { 1: read },
    });
    expect(told).toEqual({ outcome: "enters" });
    expect(changes).toMatchObject({ ended: [], enters: true });
  });

  test("does not follow a check whose run is gone: it enters, and the place ends", () => {
    const { changes, told } = verdictOf({
      asker: arriving({ content: "a" }),
      running: [started(1, { content: "a" })],
      gone: [1],
    });
    expect(told).toEqual({ outcome: "enters" });
    expect(changes).toMatchObject({ ended: [1], enters: true });
  });
});

describe("a job that waits", () => {
  test("is never one of the places that have ended, whatever is read of it", () => {
    const { changes, told } = verdictOf({
      asker: waitingFor(1),
      waiting: [job(1)],
      gone: [1],
    });
    expect(changes.ended).toEqual([]);
    expect(told.outcome).toBe("started");
  });

  test("starts in the place of a job whose run is gone, in one change", () => {
    const { changes, told } = verdictOf({
      asker: waitingFor(2),
      waiting: [job(2)],
      running: [started(1)],
      gone: [1],
    });
    expect(changes.ended).toEqual([1]);
    expect(told).toMatchObject({ outcome: "started", start: { id: 2 } });
    expect(changes.start).toMatchObject({ id: 2, cost: HEAVY, session: 2 });
  });

  test("that starts writes its turn in place of its first date, and the dates of the others that wait", () => {
    const { changes, told } = verdictOf({
      asker: waitingFor(1),
      waiting: [job(1), job(2), job(3)],
      undated: [1, 3],
    });
    expect(told.outcome).toBe("started");
    expect(changes.served).toEqual([served(1, NOW.wall), served(3, ARRIVED)]);
  });

  test("dates every session that waits and none whose place has ended, which is a change by itself", () => {
    const { changes, told } = verdictOf({
      asker: waitingFor(3),
      waiting: [job(2), job(3), job(4), job(5)],
      running: [started(1)],
      gone: [2, 5],
      undated: [2, 3, 4, 5],
    });
    expect(told.outcome).toBe("queued");
    expect(changes.served).toEqual([served(3, ARRIVED), served(4, ARRIVED)]);
    const datesOnly = { ...changes, ended: [], refusals: { kept: [], ended: [] } };
    expect(changesNothing(datesOnly)).toBeFalse();
    expect(changesNothing({ ...datesOnly, served: [] })).toBeTrue();
  });

  test("that starts past an older job of its session leaves the date of its session as it is", () => {
    const waiting = [job(2, { session: 7 }), job(3, { session: 7, cost: 0.5 })];
    const queue = {
      asker: waitingFor(3),
      waiting,
      running: [started(1, { cost: MACHINE.capacity.memory - HEAVY / 2 })],
    };
    const { changes, told } = verdictOf(queue);
    expect(told.outcome).toBe("started");
    expect(changes.served).toEqual([]);
    expect(verdictOf({ ...queue, undated: [7] }).changes.served).toEqual([served(7, ARRIVED)]);
  });

  test("is told its place and writes down the refusal of the head and its date, once", () => {
    const queue = { asker: waitingFor(2), waiting: [job(2)], running: [started(1)] };
    const first = verdictOf({ ...queue, undated: [2] });
    expect(first.told).toMatchObject({ outcome: "queued", place: { place: 1, of: 1 } });
    expect(first.changes.refusals.kept).toHaveLength(1);
    expect(first.changes.served).toEqual([served(2, ARRIVED)]);
    const again = verdictOf({ ...queue, refused: first.changes.refusals.kept });
    expect(changesNothing(again.changes)).toBeTrue();
  });
});

describe("a turn that nobody takes", () => {
  /** Job 1 has the turn and does not come; job 2 asks, and does not fit beside it. */
  const asked = (vacantFor: number, given: Partial<Looked> = {}): Looked => ({
    asker: waitingFor(2, vacantFor),
    waiting: [job(1), job(2)],
    ...given,
  });

  test("is still kept before `TURN_KEPT`: the asker waits, and is told that nothing runs", () => {
    const { changes, told } = verdictOf(asked(TURN_KEPT - 1));
    expect(told).toMatchObject({ outcome: "queued", vacant: true, place: { place: 2 } });
    expect(changes.start).toBeUndefined();
  });

  test("is lost after `TURN_KEPT`: the asker starts, and takes the turn of its session", () => {
    const { changes, told } = verdictOf(asked(TURN_KEPT));
    expect(told).toMatchObject({ outcome: "started", start: { id: 2 } });
    expect(changes.served).toEqual([served(2, NOW.wall)]);
  });

  test("is lost to one that was refused, whose refusal ends as it starts", () => {
    const { session, commandId, cost: weight } = job(2);
    const mine = { session, commandId, since: NOW, seen: NOW, weight };
    const { changes } = verdictOf(asked(TURN_KEPT, { refused: [mine] }));
    expect(changes.start).toMatchObject({ id: 2 });
    expect(changes.refusals.ended).toEqual([mine]);
  });

  test("is not lost while anything runs, however long the asker has waited", () => {
    const running = [started(3, { cost: MACHINE.capacity.memory - HEAVY / 2 })];
    const { changes, told } = verdictOf(asked(HOUR, { running }));
    expect(told).toMatchObject({ outcome: "queued", vacant: false });
    expect(changes.start).toBeUndefined();
  });

  test("is lost once the place that ran has ended: that job runs no more", () => {
    const { told } = verdictOf(asked(TURN_KEPT, { running: [started(3)], gone: [3] }));
    expect(told.outcome).toBe("started");
  });

  test.each<[string, Partial<Waiting>, Machine]>([
    ["of a job that needs more than may be booked", { cost: 1000 }, MACHINE],
    ["on a machine out of memory", {}, machineAt(undefined, "critical")],
  ])("is lost for one %s too, which then starts alone", (_, given, machine) => {
    const looked = asked(TURN_KEPT, { waiting: [job(1), job(2, given)] });
    expect(decide(look(looked), machine, NOW).told.outcome).toBe("started");
  });

  test("is seen from the first ask that finds nothing running, until something runs", () => {
    const vacant = verdictOf(asked(0)).told;
    const busy = verdictOf(asked(0, { running: [started(3)] })).told;
    const before = { wall: NOW.wall - 1, awake: NOW.awake - 1 };
    expect(vacantSince(undefined, vacant, NOW)).toEqual(NOW);
    expect(vacantSince(before, vacant, NOW)).toEqual(before);
    expect(vacantSince(before, busy, NOW)).toBeUndefined();
    expect(vacantSince(before, { outcome: "inside" }, NOW)).toBeUndefined();
  });
});
