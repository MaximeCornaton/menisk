import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import * as machine from "../../src/adapters/machine.ts";
import { identityOf } from "../../src/adapters/processes.ts";
import { openQueue, openReading } from "../../src/adapters/queue/queue-store.ts";
import { system } from "../../src/adapters/system.ts";
import { memoryShares, seenView, settledView } from "../../src/app/queue-status.ts";
import type { Reading } from "../../src/domain/awake.ts";
import { PATIENCE } from "../../src/domain/end-of-place.ts";
import type { QueueReading, StoredQueue } from "../../src/domain/stored-queue.ts";
import { BYTES_PER_GB, HOUR, MINUTE } from "../../src/domain/units.ts";
import {
  awakeOf,
  endRuns,
  GONE_RUN,
  inAct,
  leftJob,
  newJob,
  OVER_ITS_LIMIT_AGO,
  PAST_LAST_WAIT_AGO,
  readingAgo,
  readingSlept,
  remembered,
  SENSED,
  shownAs,
  simulatedProcess,
  storedJobs,
  testActs,
} from "../support.ts";

let store: StoredQueue;
beforeEach(() => {
  store = openQueue(":memory:", simulatedProcess());
});
afterEach(async () => {
  store.close();
  await endRuns();
});

/** The view the status screen shows, read as the act of the screen reads it. */
const seen = (reading: QueueReading) => testActs().run("live", (act) => seenView(reading, act));

const own = identityOf(process.pid);
const queue = (queued: Reading) => queueIn(store, queued);
const queueIn = (into: StoredQueue, queued: Reading) =>
  inAct(into, () =>
    into.jobs.add(
      newJob({ line: shownAs(["command"]), queuedAt: queued.wall, queuedAwake: queued.awake }),
    ),
  );

test("no duration is ever negative, whatever another process wrote or the clock did", () => {
  const ahead = readingAgo(-5_000);
  queue(ahead);
  const running = queue(ahead);
  inAct(store, () => store.jobs.start(running, 1, ahead));
  const lanes = seen(store).status.lanes;
  const jobs = lanes.flatMap((lane) => [...lane.running, ...lane.waiting]);
  expect(jobs.length).toBeGreaterThan(0);
  for (const job of jobs) {
    expect(job.waited).toBeGreaterThanOrEqual(0);
    if ("ran" in job) expect(job.ran).toBeGreaterThanOrEqual(0);
  }
});

test("a job dated ahead of the clock is no step of its session", () => {
  const now = clock.now().wall;
  inAct(store, () => store.history.remember(remembered({ class: "real" }), now));
  inAct(store, () => store.history.remember(remembered({ class: "ahead" }), now + HOUR));
  expect([...seen(store).finished.values()].flat().map((step) => step.class)).toEqual(["real"]);
});

const left = (startedAgo: number, commandLives = true) => {
  const now = clock.now();
  return inAct(store, () => {
    const id = store.jobs.add(leftJob(startedAgo, now));
    store.jobs.start(id, 1, readingAgo(startedAgo, now));
    if (own && commandLives) store.jobs.holdFor(GONE_RUN, own);
    return id;
  });
};

test("a command that outlived its limit and its run is shown as left behind, and nothing is stopped or freed", () => {
  const id = left(OVER_ITS_LIMIT_AGO);
  const view = seen(store);
  expect(view.running.map((job) => [job.stranded, job.counted])).toEqual([["left behind", true]]);
  expect(view.status.lanes.flatMap((lane) => lane.running)).toHaveLength(1);
  expect(inAct(store, () => storedJobs(store)).map((one) => one.id)).toEqual([id]);
});

test("a command that lives on after its stop is over is shown, not counted, with what it holds", () => {
  const id = left(PAST_LAST_WAIT_AGO);
  const forced = readingAgo(PATIENCE.lastWait);
  inAct(store, () => store.jobs.keepStop(GONE_RUN, { asked: forced, killDue: forced, found: [] }));
  const view = seen(store);
  expect(view.running.map((job) => [job.stranded, job.counted])).toEqual([["abandoned", false]]);
  expect(view.status.lanes.flatMap((lane) => lane.running)).toEqual([]);
  expect(inAct(store, () => storedJobs(store)).map((one) => one.id)).toEqual([id]);
});

test("a job that ended, whose command and run are gone, is not shown", () => {
  const id = left(PAST_LAST_WAIT_AGO, false);
  expect(seen(store).running).toEqual([]);
  expect(inAct(store, () => storedJobs(store)).map((one) => one.id)).toEqual([id]);
});

test("a job still inside its limit is not left behind", () => {
  left(10_000);
  expect(seen(store).running.map((job) => job.stranded)).toEqual([null]);
});

test("a job whose memory the system does not tell is shown with none, never with 0", () => {
  left(10_000);
  const untold = spyOn(system, "memoryOf").mockReturnValue({ kind: "untold" });
  const view = seen(store);
  untold.mockRestore();
  expect(view.running.map((job) => job.used)).toEqual([null]);
});

test("a job of which the system tells a part is shown with that, as a minimum", async () => {
  left(10_000);
  const child = Bun.spawn(["sleep", "30"]);
  const partial = spyOn(system, "memoryOf").mockImplementation((pid) =>
    pid === child.pid ? { kind: "untold" } : { kind: "told", bytes: BYTES_PER_GB },
  );
  const view = seen(store);
  partial.mockRestore();
  child.kill();
  await child.exited;
  expect(view.running.map((job) => [job.used, job.usedComplete])).toEqual([[1, false]]);
});

test("a job of which the system tells too little to show is one of which it tells nothing", async () => {
  left(10_000);
  const child = Bun.spawn(["sleep", "30"]);
  const little = spyOn(system, "memoryOf").mockImplementation((pid) =>
    pid === child.pid ? { kind: "untold" } : { kind: "told", bytes: BYTES_PER_GB / 100 },
  );
  const view = seen(store);
  little.mockRestore();
  child.kill();
  await child.exited;
  expect(view.running.map((job) => job.used)).toEqual([null]);
});

test("one reading is one act and one transaction, and its steps and its clock are those of the same moment", () => {
  let transactions = 0;
  const original = store.readAct.bind(store);
  store.readAct = (attempt, work) => {
    transactions++;
    return original(attempt, work);
  };
  const before = clock.now();
  const view = seen(store);
  const after = clock.now();
  expect(transactions).toBe(1);
  expect([view.now.wall >= before.wall, view.now.wall <= after.wall]).toEqual([true, true]);
  expect([awakeOf(view.now) >= awakeOf(before), awakeOf(view.now) <= awakeOf(after)]).toEqual([
    true,
    true,
  ]);
});

/** A machine that slept: the calendar says ten minutes, the machine ran one. */
const SLEPT = { wall: 10 * MINUTE, awake: MINUTE };

/** A job queued at the start of a sleep and started halfway, and one that still waits: gives when the sleep ended. */
function queuedAndStarted(into: StoredQueue): Reading {
  const now = clock.now();
  const queued = readingSlept(SLEPT.wall, SLEPT.awake, now);
  queueIn(into, queued);
  const id = queueIn(into, queued);
  inAct(into, () => into.jobs.start(id, 1, readingSlept(SLEPT.wall / 2, SLEPT.awake / 2, now)));
  return now;
}

/** The one running job and the one waiting job of a view, wherever their lane is, and the instant they are told at. */
function shownOf(reader: QueueReading) {
  const { now, status } = seen(reader);
  const { lanes } = status;
  return {
    now,
    running: lanes.flatMap((lane) => lane.running)[0],
    waiting: lanes.flatMap((lane) => lane.waiting)[0],
  };
}

test("what a job waited and ran is the awake time: the sleep of the machine is not in it", () => {
  const woken = queuedAndStarted(store);
  const { running, waiting, now } = shownOf(store);
  const since = awakeOf(now) - awakeOf(woken);
  expect(waiting?.waited).toBe(SLEPT.awake + since);
  expect(running?.waited).toBe(SLEPT.awake / 2);
  expect(running?.ran).toBe(SLEPT.awake / 2 + since);
});

test("a job that an older menisk wrote has no awake time: what it waited and ran is the calendar's, as it was", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const path = join(folder, "queue.db");
  const written = openQueue(path, simulatedProcess());
  const woken = queuedAndStarted(written);
  written.close();
  const db = new Database(path);
  db.run("update job set queued_awake = null, started_awake = null");
  db.close();
  const reader = openReading(path, simulatedProcess(), "none");
  const { running, waiting, now } = shownOf(reader);
  reader.close();
  rmSync(folder, { recursive: true });
  const since = now.wall - woken.wall;
  expect(running?.waited).toBe(SLEPT.wall / 2);
  expect(running?.ran).toBe(SLEPT.wall / 2 + since);
  expect(waiting?.waited).toBe(SLEPT.wall + since);
});

test("a read connection, opened after its writer let go, shows the jobs that the writer queued and started", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const path = join(folder, "queue.db");
  const written = openQueue(path, simulatedProcess());
  queuedAndStarted(written);
  const viaWriter = shownOf(written);
  written.close();
  const reader = openReading(path, simulatedProcess(), "none");
  const viaReader = shownOf(reader);
  reader.close();
  rmSync(folder, { recursive: true });
  expect(viaReader.running).toBeDefined();
  expect(viaReader.waiting).toBeDefined();
  expect(viaReader.running?.pid).toBe(viaWriter.running?.pid);
  expect(viaReader.waiting?.pid).toBe(viaWriter.waiting?.pid);
});

test("the memory the bar shares is what the jobs are expected to need, not what they use", () => {
  const job = (estimate: number, used: number | null, usedComplete = used !== null) => ({
    pid: 1,
    session: 1,
    class: "tests",
    line: "x",
    folder: "/",
    priority: false,
    queuedAt: 0,
    startedAt: 0,
    waited: 0,
    estimate,
    ran: 1,
    used,
    usedComplete,
  });
  const status: Parameters<typeof memoryShares>[0] = {
    capacity: {
      large: { memory: 10, jobs: 3 },
      small: { memory: 3, jobs: 4, each: 1 },
      workers: 1,
    },
    pressure: "normal",
    lanes: [
      { lane: "small", running: [job(0.5, 0.2), job(0.5, null)], waiting: [] },
      { lane: "large", running: [job(4, 9), job(2, 0.1)], waiting: [] },
    ],
  };
  const shares = memoryShares(status);
  expect(shares.free).toBe(4);
  expect(shares.jobs.map((one) => [one.expected, one.used])).toEqual([
    [4, 9],
    [2, 0.1],
  ]);
  expect(shares.small).toEqual({ expected: 1, used: null, usedComplete: false, limit: 3 });
  // Every small job has a figure, one of them a minimum: their sum is one too.
  const atLeast = memoryShares({
    ...status,
    lanes: [{ lane: "small", running: [job(0.5, 0.2), job(0.5, 0.3, false)], waiting: [] }],
  });
  expect(atLeast.small).toEqual({ expected: 1, used: 0.5, usedComplete: false, limit: 3 });
});

test("a status says who holds a lane, and begins no patience", async () => {
  // Two jobs that each need more than any lane: the second is refused.
  const running = queue(readingAgo(0));
  inAct(store, () => store.jobs.start(running, 1000, clock.now()));
  inAct(store, () =>
    store.jobs.add(newJob({ session: 2, line: shownAs(["command"]), defaultCost: 1000 })),
  );
  const acts = testActs();
  const view = await acts.run("status", (act) => settledView(store, act));
  expect([...view.heads.values()]).toMatchObject([{ kind: "refused" }]);
  expect(inAct(store, () => store.turns.refusals())).toEqual([]);
});

test("the pressure a status shows is the one it judged with", async () => {
  // The first reading gives the capacity of the look, the second judges: none is made for the screen.
  const reading = spyOn(machine, "readSensed")
    .mockReturnValueOnce(SENSED)
    .mockReturnValueOnce({ ...SENSED, pressure: "warning" })
    .mockReturnValue({ ...SENSED, pressure: "critical" });
  const view = await testActs().run("status", (act) => settledView(store, act));
  reading.mockRestore();
  expect(view.status.pressure).toBe("warning");
});

test("the view of the live screen says full, with the memory it gives, when the queue holds it", () => {
  const sensed = spyOn(machine, "readSensed").mockReturnValue(SENSED);
  const hardware = spyOn(machine, "readHardware").mockReturnValue(SENSED.hardware);
  const now = spyOn(clock, "now").mockReturnValue(readingAgo(0));
  try {
    inAct(store, () => store.mode.chooseMode("full", clock.now().wall));
    const { capacity, mode } = seen(store).status;
    expect([capacity.large.memory, mode?.name]).toEqual([13, "full"]);
  } finally {
    for (const one of [sensed, hardware, now]) one.mockRestore();
  }
});
