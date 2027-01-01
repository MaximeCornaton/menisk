import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { clock } from "../../src/adapters/clock.ts";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { identityOf } from "../../src/adapters/processes.ts";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import { system } from "../../src/adapters/system.ts";
import {
  lookForHolder,
  OTHERS_EVERY,
  OTHERS_KEPT,
  othersUnderPressure,
  watchOthers,
} from "../../src/app/memory-holder.ts";
import { type ReadView, seenView, settledView } from "../../src/app/queue-status.ts";
import { PATIENCE } from "../../src/domain/end-of-place.ts";
import type { OthersMemory } from "../../src/domain/holder.ts";
import type { Pressure } from "../../src/domain/queue.ts";
import type { StoredQueue } from "../../src/domain/stored-queue.ts";
import type { System } from "../../src/domain/system.ts";
import { BYTES_PER_GB, MINUTE, SECOND } from "../../src/domain/units.ts";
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
let store: StoredQueue;
let memory: Record<number, ProcessMemory>;
/** What the measure of the jobs tells where it is not the cheap figure. */
let exact: Record<number, ProcessMemory>;
/** What the system's own tool tells of the processes this user may not read. */
let others: OthersMemory;

const told = (gb: number): ProcessMemory => ({ kind: "told", bytes: gb * BYTES_PER_GB });

/** The machine lists these processes and no other, and tells `memory` of each: what it is not told of has ended. */
const listing = (given: Record<number, ProcessMemory>) => {
  memory = given;
  return spyOn(system, "pids").mockImplementation(() => Object.keys(memory).map(Number));
};

beforeEach(() => {
  store = openQueue(":memory:", simulatedProcess());
  memory = {};
  exact = {};
  others = new Map();
  spyOn(system, "leaving").mockReturnValue([]);
  const { parentOf } = system;
  // No process has the pid of an outsider: it lives while the machine tells of it.
  spyOn(system, "parentOf").mockImplementation((pid) =>
    pid < OUTSIDER ? parentOf(pid) : pid in memory ? 1 : undefined,
  );
  spyOn(system, "ownMemoryOf").mockImplementation((pid) => memory[pid] ?? { kind: "ended" });
  spyOn(system, "memoryOf").mockImplementation(
    (pid) => (pid in memory ? (exact[pid] ?? memory[pid]) : undefined) ?? { kind: "ended" },
  );
  spyOn(system, "pathOf").mockImplementation((pid) =>
    pid >= OUTSIDER ? NODE : "/usr/local/bin/bun",
  );
});
afterEach(async () => {
  mock.restore();
  store.close();
  await endRuns();
});

const settled = () => testActs().run("status", (act) => settledView(store, act));
/** As the live screen reads the queue: it sweeps nothing, so it signals no process of a test. */
const seen = () => testActs().run("live", (act) => seenView(store, act));
const holder = (pressure: Pressure = "warning", read: () => ReadView = settled) => {
  spyOn(system, "pressure").mockReturnValue(pressure);
  return lookForHolder(read, others).holder;
};

/** A job of this test's process: its command when `startedAgo` is given, else one that waits. */
const queued = (startedAgo?: number, commandLives = true) => {
  const now = clock.now();
  inAct(store, () => {
    if (startedAgo === undefined) {
      store.jobs.add({
        ...leftJob(0, now),
        ...own,
        task: taskNamed("waits"),
        line: shownAs(["command"]),
      });
      return;
    }
    store.jobs.start(store.jobs.add(leftJob(startedAgo, now)), 1, readingAgo(startedAgo, now));
    if (own && commandLives) store.jobs.holdFor(GONE_RUN, own);
  });
};

/** The command of a job that lives on after its stop is over: listed, not counted. */
const leftWithLiveProcesses = () => {
  queued(PAST_LAST_WAIT_AGO);
  const forced = readingAgo(PATIENCE.lastWait);
  inAct(store, () => store.jobs.keepStop(GONE_RUN, { asked: forced, killDue: forced, found: [] }));
};

/** What happens to the machine once the processes are listed, while the queue is read. */
const whileTheQueueIsRead = (happens: () => void) => () => {
  happens();
  return settled();
};

const ORPHAN = { name: "node", pid: OUTSIDER, processes: 1, used: 19.5, system: false };

test("under no pressure, no process is measured", () => {
  listing({ [OUTSIDER]: told(19.5) });
  const measured = spyOn(system, "ownMemoryOf");
  measured.mockClear();
  expect(holder("normal")).toBeUndefined();
  expect(measured).not.toHaveBeenCalled();
});

test("a pressure that is over when the queue is read gives nobody", () => {
  listing({ [OUTSIDER]: told(19.5) });
  spyOn(system, "pressure").mockReturnValueOnce("warning").mockReturnValue("normal");
  expect(lookForHolder(settled, others).holder).toBeUndefined();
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
    store.jobs.start(store.jobs.add(leftJob(10_000, now)), 1, readingAgo(10_000, now));
    store.jobs.holdFor(GONE_RUN, own);
    store.jobs.holdContainer({
      container: sessionOf(own),
      wrapper: GONE_RUN,
      command: own,
      startedAt: now.wall,
    });
  });
  spyOn(system.containers, "members").mockReturnValue([]);
  listing({ [process.pid]: told(20) });
  expect(holder("warning", seen)).toBeUndefined();
});

test("the menisk run of a job that waits is of the queue", () => {
  queued();
  listing({ [process.pid]: told(20) });
  expect(holder()).toBeUndefined();
});

test("a job whose place ended and whose processes live is of the queue", () => {
  leftWithLiveProcesses();
  listing({ [process.pid]: told(20) });
  expect(seen().running.map((job) => job.counted)).toEqual([false]);
  expect(holder("warning", seen)).toBeUndefined();
});

test("the live screen counts in the jobs what a job holds that no longer counts for admission", () => {
  leftWithLiveProcesses();
  listing({ [process.pid]: told(20), [OUTSIDER]: told(19.5) });
  expect(holder("warning", seen)).toBeUndefined();
});

test("the menisk run of a running job is of the queue, though not of its command", async () => {
  const child = Bun.spawn(["sleep", "30"]);
  const command = identityOf(child.pid);
  if (!own || !command) throw new Error("a process has no identity");
  const now = clock.now();
  inAct(store, () => {
    store.jobs.start(
      store.jobs.add({ ...leftJob(10_000, now), ...own }),
      1,
      readingAgo(10_000, now),
    );
    store.jobs.holdFor(own, command);
  });
  listing({ [process.pid]: told(20) });
  expect(holder()).toBeUndefined();
  child.kill();
  await child.exited;
});

test("the rows of a look are those of the queue, the ones whose place has just ended included", () => {
  queued(PAST_LAST_WAIT_AGO, false);
  expect(settled().rows.running).toHaveLength(1);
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
  // The first list is that of the look: the queue is read after it.
  listing({ [OUTSIDER]: told(19.5) }).mockImplementationOnce(() => {
    throw new NoAnswer("no list");
  });
  expect(holder()).toBeUndefined();
});

test("a process that ends while the queue is read is not told, and hides no other", () => {
  const ending = OUTSIDER + 1;
  spyOn(system, "pathOf").mockImplementation((pid) => (pid === ending ? "/usr/bin/other" : NODE));
  listing({ [OUTSIDER]: told(19.5), [ending]: told(30) });
  expect(
    holder(
      "warning",
      whileTheQueueIsRead(() => delete memory[ending]),
    ),
  ).toEqual(ORPHAN);
});

test("the processes are listed before the queue is read: a job that starts meanwhile is not told", () => {
  queued(10_000);
  listing({ [process.pid]: told(1) });
  const starts = whileTheQueueIsRead(() => {
    memory[OUTSIDER] = told(19.5);
  });
  expect(holder("warning", starts)).toBeUndefined();
});

test("programs are listed by the cheap figure, and only the candidates read by the jobs' measure", () => {
  const other = OUTSIDER + 1;
  spyOn(system, "pathOf").mockImplementation((pid) => (pid === other ? "/usr/bin/other" : NODE));
  listing({ [OUTSIDER]: told(19.5), [other]: told(2) });
  exact = { [OUTSIDER]: told(12) };
  const read = spyOn(system, "memoryOf");
  read.mockClear();
  expect(holder()).toEqual({ ...ORPHAN, used: 12 });
  expect(read.mock.calls).toEqual([[OUTSIDER]]);
});

/** A job whose stop found a process that then went its own way, which the machine is told to hold much. */
const stopThatFoundTheOutsider = () => {
  const { startOf } = system;
  spyOn(system, "startOf").mockImplementation((pid) =>
    pid < OUTSIDER ? startOf(pid) : "its start",
  );
  queued(PAST_LAST_WAIT_AGO, false);
  const forced = readingAgo(PATIENCE.lastWait);
  const found = [{ pid: OUTSIDER, born: "its start" }];
  inAct(store, () => store.jobs.keepStop(GONE_RUN, { asked: forced, killDue: forced, found }));
  listing({ [OUTSIDER]: told(19.5) });
};

for (const [asked, read] of Object.entries({ "on the screen": seen, printed: settled })) {
  test(`what the stop of a job found is of the queue, wherever it went, ${asked}`, () => {
    stopThatFoundTheOutsider();
    expect(holder("warning", read)).toBeUndefined();
  });
}

test("the memory of the jobs is the one the view read, read once", () => {
  const now = clock.now();
  if (!own) throw new Error("this process has no identity");
  inAct(store, () => {
    store.jobs.start(store.jobs.add(leftJob(10_000, now)), 1, readingAgo(10_000, now));
    store.jobs.holdFor(GONE_RUN, own);
    store.jobs.holdContainer({
      container: sessionOf(own),
      wrapper: GONE_RUN,
      command: own,
      startedAt: now.wall,
    });
  });
  const member = OUTSIDER + 1;
  spyOn(system.containers, "members").mockReturnValue([member]);
  const read = spyOn(system.containers, "memory").mockReturnValue({ gb: 20, complete: true });
  listing({ [member]: told(1), [OUTSIDER]: told(19.5) });
  expect(holder("warning", seen)).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(1);
});

/** The tool of the system answers when the test says, and counts what it was asked. */
const tool = () => {
  const asked: PromiseWithResolvers<OthersMemory>[] = [];
  spyOn(system, "othersMemory").mockImplementation(() => {
    const reading = Promise.withResolvers<OthersMemory>();
    asked.push(reading);
    return reading.promise;
  });
  const answer = async (found: OthersMemory) => {
    asked.at(-1)?.resolve(found);
    await Bun.sleep(0);
  };
  return { asked, answer };
};

const HELD_BY_ANOTHER: OthersMemory = new Map([[OUTSIDER, 19.5 * BYTES_PER_GB]]);

test("a process this user may not read is named by what the system's tool tells of it", async () => {
  listing({ [process.pid]: told(1), [OUTSIDER]: { kind: "untold" } });
  spyOn(system, "pressure").mockReturnValue("warning");
  spyOn(system, "othersMemory").mockResolvedValue(HELD_BY_ANOTHER);
  others = await othersUnderPressure();
  expect(holder()).toEqual(ORPHAN);
});

test("a process this user may read is named as its own, whatever the system's tool tells of it", () => {
  spyOn(system, "pathOf").mockReturnValue("/usr/libexec/agent");
  listing({ [OUTSIDER]: told(19.5) });
  others = new Map([[OUTSIDER, 30 * BYTES_PER_GB]]);
  expect(holder()).toMatchObject({ used: 19.5, system: false });
});

test("under no pressure, and where the pressure is not told, the system's tool is not asked", async () => {
  const { asked } = tool();
  const pressure = spyOn(system, "pressure").mockReturnValue("normal");
  expect((await othersUnderPressure()).size).toBe(0);
  pressure.mockImplementation(() => {
    throw new NoAnswer("no pressure");
  });
  expect((await othersUnderPressure()).size).toBe(0);
  expect(asked).toHaveLength(0);
});

test("a screen never waits for the tool, and asks it again a minute after its answer", async () => {
  let at = 0;
  const { look } = watchOthers({ now: () => ({ wall: at, awake: at, local: at }) });
  const { asked, answer } = tool();
  const pressure = spyOn(system, "pressure").mockReturnValue("normal");
  expect(look().size).toBe(0);
  expect(asked).toHaveLength(0);

  pressure.mockReturnValue("critical");
  expect(look().size).toBe(0);
  // One reading in flight, however long it takes.
  at = 5 * OTHERS_EVERY;
  expect(look().size).toBe(0);
  expect(asked).toHaveLength(1);

  await answer(HELD_BY_ANOTHER);
  expect(look()).toEqual(HELD_BY_ANOTHER);
  at += OTHERS_EVERY - 1;
  expect(look()).toEqual(HELD_BY_ANOTHER);
  expect(asked).toHaveLength(1);
  at += 1;
  // The last answer serves until the next one is in.
  expect(look()).toEqual(HELD_BY_ANOTHER);
  expect(asked).toHaveLength(2);
});

test("the figures of a reading outlive one that gives no answer, until the next answers", async () => {
  /** What a reading takes on a loaded Mac, and one that is given up. */
  const [TAKES, GIVEN_UP] = [4 * SECOND, 6 * SECOND];
  let at = 0;
  const { look } = watchOthers({ now: () => ({ wall: at, awake: at, local: at }) });
  const { asked, answer } = tool();
  spyOn(system, "pressure").mockReturnValue("warning");
  /** Looks every second for `span`, and gives the looks that had no figure. */
  const without = (span: number) => {
    const empty: number[] = [];
    for (const end = at + span; at < end; at += SECOND) if (look().size === 0) empty.push(at);
    return empty;
  };
  look();
  await answer(HELD_BY_ANOTHER);
  expect(without(OTHERS_EVERY + GIVEN_UP)).toEqual([]);
  await answer(new Map());
  expect(without(OTHERS_EVERY + TAKES)).toEqual([]);
  expect(asked).toHaveLength(3);
  await answer(HELD_BY_ANOTHER);
  const answeredAt = at;
  // No other reading answers: the figures end, and do not stay for the rest of the day.
  expect(without(OTHERS_KEPT + SECOND)).toEqual([answeredAt + OTHERS_KEPT]);
  expect(OTHERS_KEPT).toBeLessThanOrEqual(3 * MINUTE);
});

test("a screen that closes ends the reading in flight", () => {
  const { look, close } = watchOthers();
  const signals: (AbortSignal | undefined)[] = [];
  spyOn(system, "othersMemory").mockImplementation((unwanted) => {
    signals.push(unwanted);
    return Promise.withResolvers<OthersMemory>().promise;
  });
  spyOn(system, "pressure").mockReturnValue("warning");
  look();
  expect(signals.map((one) => one?.aborted)).toEqual([false]);
  close();
  expect(signals.map((one) => one?.aborted)).toEqual([true]);
});
