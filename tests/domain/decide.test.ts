import { describe, expect, test } from "bun:test";
import { type Asker, changesNothing, decide, type Snapshot } from "../../src/domain/decide.ts";
import type { Alive } from "../../src/domain/end-of-place.ts";
import { refusalId } from "../../src/domain/refusal.ts";
import { HEAVY, MACHINE } from "../support.ts";

const NOW = { wall: 1_800_000_000_000, awake: 100_000_000 };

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
  lane: "large",
  session: id,
  priority: false,
  queuedAt: NOW.wall,
  servedAt: null,
  refusedFor: null,
  ...given,
});

const started = (id: number, given: Partial<Running> = {}): Running => ({
  ...job(id),
  startedAt: NOW.wall,
  startedAwake: NOW.awake,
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
}

function look({ asker, waiting = [], running = [], gone = [], read = {} }: Looked): Snapshot {
  const alive = new Map(
    [...waiting, ...running].map(({ id }) => [
      id,
      { wrapper: !gone.includes(id), command: false, contained: false, ...read[id] },
    ]),
  );
  return { asker, waiting, running, refusals: new Map(), alive };
}

const verdictOf = (looked: Looked) => decide(look(looked), MACHINE, NOW);
const waitingFor = (id: number): Asker => ({ kind: "waiting", id });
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
    expect(changes.start).toMatchObject({ id: 2, lane: "large", cost: HEAVY, session: 2 });
    // Its first date, then its turn: the last one stands.
    expect(changes.served.at(-1)).toEqual({ lane: "large", session: 2, at: NOW.wall });
  });

  test("that arrives has those that wait dated before it takes its row", () => {
    const ahead = job(1, { queuedAt: NOW.wall + 1, servedAt: NOW.wall + 1 });
    const { changes, told } = verdictOf({ asker: arriving(), waiting: [ahead] });
    expect(told).toEqual({ outcome: "enters" });
    expect(changes.served).toEqual([{ lane: "large", session: 1, at: NOW.wall }]);
  });

  test("that starts past an older job of its session leaves the date of its session as it was", () => {
    const dated = { session: 7, servedAt: NOW.wall - 1 };
    const waiting = [job(2, { ...dated, cost: HEAVY }), job(3, { ...dated, cost: 0.5 })];
    const { changes, told } = verdictOf({
      asker: waitingFor(3),
      waiting,
      running: [started(1, { cost: 1 })],
    });
    expect(told.outcome).toBe("started");
    expect(changes.served).toEqual([]);
  });

  test("is told its place and writes down the refusal of the head and its date, once", () => {
    const queue = { waiting: [job(2)], running: [started(1)] };
    const first = verdictOf({ asker: waitingFor(2), ...queue });
    expect(first.told).toMatchObject({ outcome: "queued", place: { place: 1, of: 1 } });
    expect(first.changes.refusals.kept).toHaveLength(1);
    expect(first.changes.served).toEqual([{ lane: "large", session: 2, at: NOW.wall }]);
    const again = decide(
      {
        ...look({ asker: waitingFor(2), ...queue, waiting: [job(2, { servedAt: NOW.wall })] }),
        refusals: new Map(first.changes.refusals.kept.map((one) => [refusalId(one), one])),
      },
      MACHINE,
      NOW,
    );
    expect(changesNothing(again.changes)).toBeTrue();
  });
});
