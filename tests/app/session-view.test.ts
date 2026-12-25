import { describe, expect, test } from "bun:test";
import type { SessionFacts } from "../../src/adapters/agents/agent.ts";
import type { FinishedStep } from "../../src/adapters/queue-store.ts";
import type { JobStatus, QueueStatus } from "../../src/app/queue-status.ts";
import { groupBySession } from "../../src/app/session-view.ts";
import type { Stranded } from "../../src/domain/end-of-place.ts";
import { placed, spanOf } from "../support.ts";

const NOW = { wall: 1_000_000, awake: 400_000, local: 50_000 };
/** A job that waited `waited` ms awake, since the instant `queuedAt` (the wall clock is ahead of it by the sleep, if any). */
const waiting = (
  pid: number,
  session: number,
  waited: number,
  queuedAt = NOW.wall - waited,
): JobStatus => ({
  pid,
  session,
  class: "tests",
  line: "bun test",
  folder: "/work/shop",
  priority: false,
  queuedAt,
  waited,
  estimate: 1,
});
const running = (pid: number, session: number, ran: number, startedAt = NOW.wall - ran) => ({
  ...waiting(pid, session, 0),
  startedAt,
  ran,
  used: 1,
  usedComplete: true,
});
const status = (large: QueueStatus["lanes"][number]): QueueStatus => ({
  capacity: {
    large: { memory: 10, jobs: 2 },
    small: { memory: 2, jobs: 2, each: 1 },
    threads: 1,
    workers: 1,
  },
  pressure: "normal",
  lanes: [{ lane: "small", running: [], waiting: [] }, large],
});
const ended = (at: number, klass = "lint"): FinishedStep => ({
  class: klass,
  outcome: "passed",
  ran: spanOf(1),
  at,
});

const group = (
  large: QueueStatus["lanes"][number],
  open: Record<number, SessionFacts> = {},
  recent: Record<number, FinishedStep[]> = {},
  stranded: [number, Stranded][] = [],
  small: QueueStatus["lanes"][number] = { lane: "small", running: [], waiting: [] },
) =>
  groupBySession(
    {
      hardware: { memory: 16, cores: 4 },
      status: { ...status(large), lanes: [small, large] },
      heads: new Map(),
      now: NOW,
      running: [small, large].flatMap(({ lane, running }) =>
        running.map((job) => ({
          ...job,
          lane,
          counted: true,
          stranded: new Map(stranded).get(job.pid) ?? null,
        })),
      ),
      finished: new Map(Object.entries(recent).map(([pid, steps]) => [Number(pid), steps])),
    },
    new Map(Object.entries(open).map(([pid, facts]) => [Number(pid), facts])),
  );

describe("the sessions of a reading", () => {
  test("a session of its own for each one that runs or waits, with the place of what waits", () => {
    const sessions = group({
      lane: "large",
      running: [running(1, 10, 5_000)],
      waiting: placed([waiting(2, 10, 3_000), waiting(3, 20, 2_000)]),
    });
    const places = Object.fromEntries(
      sessions.map((one) => [one.pid, one.waiting.map((job) => job.place)]),
    );
    expect(places).toEqual({ 10: [1], 20: [2] });
  });

  test("the activity of a session is an instant: a sleep that shortened the awake times changes no order", () => {
    // 50 s ago by the wall clock for session 10, 10 s ago for 20; but 10 only waited 10 ms awake (the machine slept).
    const sessions = group({
      lane: "large",
      running: [],
      waiting: placed([
        waiting(1, 10, 10, NOW.wall - 50_000),
        waiting(2, 20, 9_000, NOW.wall - 10_000),
      ]),
    });
    expect(sessions.map((one) => one.pid)).toEqual([20, 10]);
  });

  test("the longest running comes first, by its start", () => {
    const [session] = group({
      lane: "large",
      running: [running(1, 10, 10, NOW.wall - 1_000), running(2, 10, 5_000, NOW.wall - 50_000)],
      waiting: [],
    });
    expect(session?.running.map((job) => job.pid)).toEqual([2, 1]);
  });

  test("those that run or wait come first, then the others, each the most recent first", () => {
    const sessions = group(
      { lane: "large", running: [], waiting: placed([waiting(1, 30, 1_000)]) },
      { 40: { pid: 40, state: { is: "waits", since: NOW.wall - 9_000 } } },
      { 50: [ended(NOW.wall - 1_000)], 60: [ended(NOW.wall - 5_000)] },
    );
    expect(sessions.map((one) => one.pid)).toEqual([30, 50, 60, 40]);
  });

  test("the order does not change between two readings of the same thing", () => {
    const large = {
      lane: "large" as const,
      running: [running(1, 10, 5_000), running(2, 20, 5_000)],
      waiting: [],
    };
    expect(group(large).map((one) => one.pid)).toEqual(group(large).map((one) => one.pid));
  });

  test("a session that is quiet and says nothing is left out", () => {
    const sessions = group(
      { lane: "large", running: [], waiting: [] },
      { 40: { pid: 40, name: "idle" }, 41: { pid: 41, state: { is: "working", since: NOW.wall } } },
    );
    expect(sessions).toEqual([]);
  });

  test("shows what the agent says of itself: its name, and that it waits for the person", () => {
    const [session] = group(
      { lane: "large", running: [running(1, 10, 5_000)], waiting: [] },
      { 10: { pid: 10, name: "shop", state: { is: "waits", since: NOW.wall - 60_000 } } },
    );
    expect(session).toMatchObject({ name: "shop", state: { is: "waits" } });
  });

  test("what waits is in the order it is served, the lanes side by side, small first", () => {
    const [session] = group(
      {
        lane: "large",
        running: [],
        waiting: placed([waiting(1, 10, 1_000), waiting(2, 10, 9_000), waiting(3, 10, 5_000)]),
      },
      {},
      {},
      [],
      {
        lane: "small",
        running: [],
        waiting: placed([waiting(4, 10, 2_000), waiting(5, 10, 3_000)]),
      },
    );
    expect(session?.waiting.map((job) => [job.pid, job.lane, job.place])).toEqual([
      [4, "small", 1],
      [1, "large", 1],
      [5, "small", 2],
      [2, "large", 2],
      [3, "large", 3],
    ]);
  });

  test("a job that runs on after its run, past its limit, is marked and the others are not", () => {
    const [session] = group(
      { lane: "large", running: [running(1, 10, 5_000), running(2, 10, 4_000)], waiting: [] },
      {},
      {},
      [[2, "left behind"]],
    );
    expect(session?.running.map((job) => [job.pid, job.stranded])).toEqual([
      [1, null],
      [2, "left behind"],
    ]);
  });
});
