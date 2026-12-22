import { afterEach, beforeEach, expect, test } from "bun:test";
import { identityOf } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { memoryShares, seenView } from "../../src/app/queue-status.ts";
import { LEFT_LIMIT_MINUTES, OVER_ITS_LIMIT_AGO, PLACE_FREED_AGO } from "../support.ts";

let store: QueueStore;
beforeEach(() => {
  store = new QueueStore(":memory:");
});
afterEach(() => store.close());

const own = identityOf(process.pid);
const queue = (queuedAt: number) =>
  store.add({
    pid: process.pid,
    born: own?.born ?? "",
    session: 1,
    class: "other",
    task: "task",
    line: "command",
    folder: "/",
    content: null,
    priority: false,
    defaultCost: 1,
    givenCost: null,
    timeout: 1,
    queuedAt,
  });

test("no duration is ever negative, whatever another process wrote or the clock did", () => {
  const ahead = Date.now() + 5_000;
  queue(ahead);
  const running = queue(ahead);
  store.start(running, 1, ahead);
  const lanes = seenView(store).status.lanes;
  const jobs = lanes.flatMap((lane) => [...lane.running, ...lane.waiting]);
  expect(jobs.length).toBeGreaterThan(0);
  for (const job of jobs) {
    expect(job.waited).toBeGreaterThanOrEqual(0);
    if ("ran" in job) expect(job.ran).toBeGreaterThanOrEqual(0);
  }
});

const FOREIGN = "not any process";
const left = (startedAgo: number, commandLives = true) => {
  const now = Date.now();
  const id = store.add({
    pid: 2_147_483_000,
    born: FOREIGN,
    session: 1,
    class: "tests",
    task: "left",
    line: "sleep 99",
    folder: "/",
    content: null,
    priority: false,
    defaultCost: 1,
    givenCost: null,
    timeout: LEFT_LIMIT_MINUTES,
    queuedAt: now - startedAgo,
  });
  store.start(id, 1, now - startedAgo);
  if (own && commandLives) store.holdFor(id, own);
  return id;
};

test("a command that outlived its limit and its run is shown as left behind, and nothing is stopped or freed", () => {
  const id = left(OVER_ITS_LIMIT_AGO);
  const view = seenView(store);
  expect(view.running.map((job) => [job.stranded, job.counted])).toEqual([["left behind", true]]);
  expect(view.status.lanes.flatMap((lane) => lane.running)).toHaveLength(1);
  expect(store.jobs().map((one) => one.id)).toEqual([id]);
});

test("a command that lives on after its place was freed is shown, not counted, with what it holds", () => {
  const id = left(PLACE_FREED_AGO);
  const view = seenView(store);
  expect(view.running.map((job) => [job.stranded, job.counted])).toEqual([["left behind", false]]);
  expect(view.status.lanes.flatMap((lane) => lane.running)).toEqual([]);
  expect(store.jobs().map((one) => one.id)).toEqual([id]);
});

test("a job that ended, whose command and run are gone, is not shown", () => {
  const id = left(PLACE_FREED_AGO, false);
  expect(seenView(store).running).toEqual([]);
  expect(store.jobs().map((one) => one.id)).toEqual([id]);
});

test("a job still inside its limit is not left behind", () => {
  left(10_000);
  expect(seenView(store).running.map((job) => job.stranded)).toEqual([null]);
});

test("one reading is one transaction, and its steps and its clock are those of the same moment", () => {
  let transactions = 0;
  const original = store.transaction.bind(store);
  store.transaction = (work) => {
    transactions++;
    return original(work);
  };
  const before = Date.now();
  const view = seenView(store);
  expect(transactions).toBe(1);
  expect(view.now).toBeGreaterThanOrEqual(before);
  expect(view.now).toBeLessThanOrEqual(Date.now());
});

test("the memory the bar shares is what the jobs are expected to need, not what they use", () => {
  const job = (estimate: number, used: number | null) => ({
    pid: 1,
    session: 1,
    class: "tests",
    line: "x",
    folder: "/",
    priority: false,
    waited: 0,
    estimate,
    ran: 1,
    used,
  });
  const shares = memoryShares({
    capacity: {
      large: { memory: 10, jobs: 3 },
      small: { memory: 3, jobs: 4, each: 1 },
      threads: 1,
      workers: 1,
    },
    pressure: "normal",
    lanes: [
      { lane: "small", running: [job(0.5, 0.2), job(0.5, null)], waiting: [] },
      { lane: "large", running: [job(4, 9), job(2, 0.1)], waiting: [] },
    ],
  });
  expect(shares.free).toBe(4);
  expect(shares.jobs.map((one) => [one.expected, one.used])).toEqual([
    [4, 9],
    [2, 0.1],
  ]);
  expect(shares.small).toEqual({ expected: 1, used: null, limit: 3 });
});
