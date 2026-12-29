import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { clock } from "../../src/adapters/clock.ts";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { identityOf } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { system } from "../../src/adapters/system.ts";
import { lookForHolder } from "../../src/app/memory-holder.ts";
import { seenView, settledView } from "../../src/app/queue-status.ts";
import { PATIENCE } from "../../src/domain/end-of-place.ts";
import type { Pressure } from "../../src/domain/queue.ts";
import type { System } from "../../src/domain/system.ts";
import { BYTES_PER_GB } from "../../src/domain/units.ts";
import { sessionOf } from "../cli/machine.ts";
import {
  endRuns,
  GONE_RUN,
  inAct,
  leftJob,
  PAST_LAST_WAIT_AGO,
  readingAgo,
  shownAs,
  simulatedProcess,
  taskNamed,
  testActs,
} from "../support.ts";

/** A process of no row of the queue, which the machine is told to hold much: no process has this pid. */
const OUTSIDER = 2_000_000_001;
type ProcessMemory = ReturnType<System["ownMemoryOf"]>;

const NODE = "/opt/homebrew/bin/node";
const own = identityOf(process.pid);
let store: QueueStore;
let memory: Record<number, ProcessMemory>;

const told = (gb: number): ProcessMemory => ({ kind: "told", bytes: gb * BYTES_PER_GB });

/** The machine lists these processes and no other, and tells `memory` of each: what it is not told of has ended. */
const listing = (given: Record<number, ProcessMemory>) => {
  memory = given;
  return spyOn(system, "pids").mockImplementation(() => Object.keys(memory).map(Number));
};

beforeEach(() => {
  store = new QueueStore(":memory:", simulatedProcess());
  memory = {};
  spyOn(system, "leaving").mockReturnValue([]);
  const { parentOf } = system;
  // No process has the pid of an outsider: it lives while the machine tells of it.
  spyOn(system, "parentOf").mockImplementation((pid) =>
    pid < OUTSIDER ? parentOf(pid) : pid in memory ? 1 : undefined,
  );
  spyOn(system, "ownMemoryOf").mockImplementation((pid) => memory[pid] ?? { kind: "ended" });
  spyOn(system, "memoryOf").mockImplementation((pid) => memory[pid] ?? { kind: "ended" });
  spyOn(system, "pathOf").mockImplementation((pid) =>
    pid >= OUTSIDER ? NODE : "/usr/local/bin/bun",
  );
});
afterEach(() => {
  mock.restore();
  store.close();
  endRuns();
});

const looked = () => testActs().run("status", (act) => settledView(store, act)).looked;
const holder = (pressure: Pressure = "warning") => lookForHolder(pressure, looked());

/** A job of this test's process: its command when `startedAgo` is given, else one that waits. */
const queued = (startedAgo?: number, commandLives = true) => {
  const now = clock.now();
  inAct(store, () => {
    if (startedAgo === undefined) {
      store.add({
        ...leftJob(0, now),
        ...own,
        task: taskNamed("waits"),
        line: shownAs(["command"]),
      });
      return;
    }
    store.start(store.add(leftJob(startedAgo, now)), 1, readingAgo(startedAgo, now));
    if (own && commandLives) store.holdFor(GONE_RUN, own);
  });
};

/** The command of a job that lives on after its stop is over: listed, not counted. */
const leftWithLiveProcesses = () => {
  queued(PAST_LAST_WAIT_AGO);
  const forced = readingAgo(PATIENCE.lastWait);
  inAct(store, () => store.keepStop(GONE_RUN, { asked: forced, killDue: forced, found: [] }));
};

/** What happens to the machine while the queue is read: the programs on their way out are the last thing asked. */
const whileTheQueueIsRead = (happens: () => void) =>
  spyOn(system, "leaving").mockImplementation(() => {
    happens();
    return [];
  });

const ORPHAN = { name: "node", pid: OUTSIDER, processes: 1, used: 19.5 };

test("under no pressure, no process is measured", () => {
  const pids = listing({ [OUTSIDER]: told(19.5) });
  const rows = looked();
  pids.mockClear();
  expect(lookForHolder("normal", rows)).toBeUndefined();
  expect(pids).not.toHaveBeenCalled();
});

test("what holds more than the jobs is named, and a job's command is never an outsider", () => {
  queued(10_000);
  listing({ [process.pid]: told(8), [OUTSIDER]: told(19.5) });
  expect(holder()).toEqual(ORPHAN);
  expect(holder("critical")).toEqual(ORPHAN);
});

test("what a job holds below its command is of the queue, even as one program with an outsider", async () => {
  queued(10_000);
  const child = Bun.spawn(["sleep", "30"]);
  spyOn(system, "pathOf").mockReturnValue(NODE);
  listing({ [process.pid]: told(1), [child.pid]: told(20), [OUTSIDER]: told(25) });
  expect(holder()).toEqual({ ...ORPHAN, used: 25 });
  child.kill();
  await child.exited;
});

test("the guard of a job with a container is of the queue, though not a member of it", () => {
  const now = clock.now();
  if (!own) throw new Error("this process has no identity");
  inAct(store, () => {
    store.start(store.add(leftJob(10_000, now)), 1, readingAgo(10_000, now));
    store.holdFor(GONE_RUN, own);
    store.holdContainer({
      container: sessionOf(own),
      wrapper: GONE_RUN,
      command: own,
      startedAt: now.wall,
    });
  });
  spyOn(system.containers, "members").mockReturnValue([]);
  listing({ [process.pid]: told(20) });
  const seen = testActs().run("live", (act) => seenView(store, act));
  expect(lookForHolder("warning", seen.looked)).toBeUndefined();
});

test("the menisk run of a job that waits is of the queue", () => {
  queued();
  listing({ [process.pid]: told(20) });
  expect(holder()).toBeUndefined();
});

test("a job whose place ended and whose processes live is of the queue", () => {
  leftWithLiveProcesses();
  listing({ [process.pid]: told(20) });
  // Read as the live screen reads it: the sweep of `settledView` would signal this very process.
  const seen = testActs().run("live", (act) => seenView(store, act));
  expect(seen.running.map((job) => job.counted)).toEqual([false]);
  expect(lookForHolder("warning", seen.looked)).toBeUndefined();
});

test("the rows of a look are those of the queue, the ones whose place has just ended included", () => {
  queued(PAST_LAST_WAIT_AGO, false);
  expect(looked().running).toHaveLength(1);
});

test("a process with no row of the queue is outside it, whoever started it", () => {
  listing({ [process.pid]: told(1), [OUTSIDER]: told(19.5) });
  expect(holder()).toEqual(ORPHAN);
});

test("a program on its way out is not told a second time", async () => {
  const child = Bun.spawn(["sleep", "30"]);
  spyOn(system, "leaving").mockReturnValue([child.pid]);
  listing({ [child.pid]: told(20) });
  expect(holder()).toBeUndefined();
  child.kill();
  await child.exited;
});

test("what ended since the list, or is another user's, is left out of the sum", () => {
  const untold = OUTSIDER + 1;
  listing({
    [OUTSIDER]: told(19.5),
    [untold]: { kind: "untold" },
    [OUTSIDER + 2]: { kind: "ended" },
  });
  expect(holder()).toEqual(ORPHAN);
});

test("nobody is named where the memory of a job cannot be told", () => {
  queued(10_000);
  listing({ [process.pid]: { kind: "untold" }, [OUTSIDER]: told(19.5) });
  expect(holder()).toBeUndefined();
});

test("nobody is named where the processes cannot be listed", () => {
  const rows = looked();
  spyOn(system, "pids").mockImplementation(() => {
    throw new NoAnswer("no list");
  });
  expect(lookForHolder("warning", rows)).toBeUndefined();
});

test("a process that ends while the queue is read is not told, and hides no other", () => {
  const ending = OUTSIDER + 1;
  spyOn(system, "pathOf").mockImplementation((pid) => (pid === ending ? "/usr/bin/other" : NODE));
  listing({ [OUTSIDER]: told(19.5), [ending]: told(30) });
  whileTheQueueIsRead(() => delete memory[ending]);
  expect(holder()).toEqual(ORPHAN);
});

test("the processes are listed before the queue is read: what starts meanwhile is not told", () => {
  queued(10_000);
  listing({ [process.pid]: told(1) });
  whileTheQueueIsRead(() => {
    memory[OUTSIDER] = told(19.5);
  });
  expect(holder()).toBeUndefined();
});

test("what a job holds is found once, for the family and for the sum of the jobs", () => {
  const now = clock.now();
  if (!own) throw new Error("this process has no identity");
  inAct(store, () => {
    store.start(store.add(leftJob(10_000, now)), 1, readingAgo(10_000, now));
    store.holdFor(GONE_RUN, own);
    store.holdContainer({
      container: sessionOf(own),
      wrapper: GONE_RUN,
      command: own,
      startedAt: now.wall,
    });
  });
  const rows = testActs().run("live", (act) => seenView(store, act)).looked;
  const member = OUTSIDER + 1;
  const members = spyOn(system.containers, "members").mockReturnValue([member]);
  listing({ [member]: told(8), [OUTSIDER]: told(19.5) });
  spyOn(system, "pathOf").mockReturnValue(NODE);
  expect(lookForHolder("warning", rows)).toEqual(ORPHAN);
  expect(members).toHaveBeenCalledTimes(1);
});
