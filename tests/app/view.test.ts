import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock } from "../../src/adapters/clock.ts";
import { openQueue, openReading } from "../../src/adapters/queue/queue-store.ts";
import { system } from "../../src/adapters/system.ts";
import { poll } from "../../src/app/poll.ts";
import { seenView, settledView } from "../../src/app/queue-status.ts";
import type { ProcessIdentity } from "../../src/domain/processes.ts";
import type { StoredQueue } from "../../src/domain/stored-queue.ts";
import type { System } from "../../src/domain/system.ts";
import {
  arrivalOf,
  containerRows,
  HEAVY,
  inAct,
  inReadAct,
  newJob,
  SENSED,
  simulatedProcess,
  storedJobs,
  testActs,
} from "../support.ts";

// A pid says something in one view of the processes (`System.view`). A sandbox with its own process numbers does not
// see the job that runs outside: it must not take it for ended.

const HERE = () => "pid:[2]";
const THERE = () => "pid:[1]";
const NO_VIEW = () => undefined;
/** A `menisk run` that no process of this machine is: what a job of another view looks like from here. */
const UNSEEN: ProcessIdentity = { pid: 2 ** 30, born: "first-boot:100" };

let folder: string;
let path: string;
let opened: StoredQueue[] = [];
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  path = join(folder, "queue.db");
});
afterEach(() => {
  for (const store of opened) store.close();
  opened = [];
  rmSync(folder, { recursive: true });
});

const open = (view: System["view"]): StoredQueue => {
  const store = openQueue(path, simulatedProcess(), { view });
  opened.push(store);
  return store;
};

/** A heavy job that runs, with its container and a stop under way. */
function running(store: StoredQueue, run: ProcessIdentity = UNSEEN): void {
  inAct(store, () => {
    const id = store.jobs.add(newJob({ ...run, defaultCost: HEAVY, weight: HEAVY }));
    store.jobs.start(id, HEAVY, clock.now());
    store.jobs.holdContainer({
      container: { kind: "session", id: run.pid, born: run.born },
      wrapper: run,
      command: run,
      startedAt: clock.now().wall,
    });
    store.jobs.keepStop(run, { asked: clock.now(), killDue: null, found: [] });
  });
}

const pidsIn = (store: StoredQueue) =>
  inReadAct(store, () => storedJobs(store).map(({ pid }) => pid));

/** One poll of this `menisk run`, which arrives with a heavy job. */
async function arrive(store: StoredQueue) {
  const arrival = await arrivalOf();
  const asking = {
    store,
    arrival: { ...arrival, job: { ...arrival.job, defaultCost: HEAVY } },
    key: null,
    read: () => SENSED,
    describe: () => "",
  };
  return testActs().run("runPoll", (act) => poll(act, asking));
}

const status = (store: StoredQueue) => testActs().run("status", (act) => settledView(store, act));
const shown = (view: { status: { lanes: { running: { pid: number }[] }[] } }) =>
  view.status.lanes.flatMap((lane) => lane.running.map(({ pid }) => pid));

describe("a row of another view", () => {
  test("survives a poll, which neither counts it nor frees it", async () => {
    const there = open(THERE);
    running(there);
    expect(await arrive(open(HERE))).toMatchObject({ outcome: "started" });
    expect(pidsIn(there)).toEqual([UNSEEN.pid]);
    expect(containerRows(path)).toHaveLength(1);
  });

  test("survives a status and its sweep, and is shown by neither screen", async () => {
    const there = open(THERE);
    running(there);
    const here = open(HERE);
    expect(shown(await status(here))).toEqual([]);
    expect(testActs().run("live", (act) => seenView(here, act)).running).toEqual([]);
    expect(pidsIn(there)).toEqual([UNSEEN.pid]);
    expect(containerRows(path)).toHaveLength(1);
    expect(inReadAct(there, () => there.jobs.stops().size)).toBe(1);
  });

  test("takes no write by its run: no stop, no command, no leaving", () => {
    const there = open(THERE);
    running(there);
    const before = inReadAct(there, () => storedJobs(there));
    const here = open(HERE);
    const answers = inAct(here, () => {
      here.jobs.holdFor(UNSEEN, { pid: 1, born: "other" });
      here.jobs.leave(UNSEEN);
      return {
        row: here.jobs.rowStop(UNSEEN),
        kept: here.jobs.keepStop(UNSEEN, { asked: clock.now(), killDue: null, found: [] }),
      };
    });
    expect(answers).toEqual({ row: undefined, kept: false });
    expect(inReadAct(there, () => storedJobs(there))).toEqual(before);
  });

  // Two sandboxes can give two runs the same pid and the same start tick.
  test("is not taken for the one of a run of the same pid and start here", () => {
    const there = open(THERE);
    running(there);
    const here = open(HERE);
    running(here);
    inAct(here, () => here.jobs.leave(UNSEEN));
    expect(pidsIn(here)).toEqual([]);
    expect(pidsIn(there)).toEqual([UNSEEN.pid]);
  });
});

test("a view judges its own rows as before: an ended job is freed by its status", async () => {
  const here = open(HERE);
  running(here);
  await status(here);
  expect(pidsIn(here)).toEqual([]);
  expect(containerRows(path)).toEqual([]);
});

test("a row with no view, of an older menisk or of a program that tells none, is judged by all", async () => {
  running(open(NO_VIEW));
  const here = open(HERE);
  expect(pidsIn(here)).toEqual([UNSEEN.pid]);
  await status(here);
  expect(pidsIn(here)).toEqual([]);
});

test("a program that cannot tell its view judges every row, as before", async () => {
  const there = open(THERE);
  running(there);
  await status(open(NO_VIEW));
  expect(pidsIn(there)).toEqual([]);
});

test("a file of an older menisk, with no view yet, is read whole and upgraded with rows that have none", () => {
  running(open(HERE));
  const older = new Database(path);
  older.run("alter table job drop column view");
  older.close();
  const reader = openReading(path, simulatedProcess(), "none", THERE);
  expect(inReadAct(reader, () => reader.jobs.running())).toHaveLength(1);
  reader.close();
  expect(pidsIn(open(THERE))).toEqual([UNSEEN.pid]);
});

test("the view a job is written in is the one the system tells", () => {
  const store = openQueue(path, simulatedProcess());
  opened.push(store);
  inAct(store, () => store.jobs.add(newJob()));
  const file = new Database(path, { readonly: true });
  expect(file.query("select view from job").all()).toEqual([{ view: system.view() ?? null }]);
  file.close();
});

describe("a row of a view that no boot can bring back", () => {
  const NOW: ProcessIdentity = { pid: 7, born: "second-boot:1" };

  test("leaves with its container and stop, and only when nobody here judges it", () => {
    const there = open(THERE);
    running(there);
    const here = open(HERE);
    running(here, { pid: UNSEEN.pid + 1, born: UNSEEN.born });
    running(there, { pid: UNSEEN.pid + 2, born: NOW.born });
    inAct(here, () => here.jobs.forgetEndedBoots(NOW));
    // Of this boot and unseen: it stays. Of an earlier boot and judged here: the sweep's.
    expect(pidsIn(there)).toEqual([UNSEEN.pid + 2]);
    expect(pidsIn(here)).toEqual([UNSEEN.pid + 1]);
    expect(containerRows(path)).toHaveLength(2);
  });

  test("is asked for by the run that enters the queue", async () => {
    const here = open(HERE);
    const forget = spyOn(here.jobs, "forgetEndedBoots");
    await arrive(here);
    expect(forget).toHaveBeenCalledWith(expect.objectContaining({ pid: process.pid }));
  });
});
