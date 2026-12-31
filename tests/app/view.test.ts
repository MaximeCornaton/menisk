import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, type Mock, spyOn, test } from "bun:test";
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

const HERE = "pid:[2]";
const THERE = "pid:[1]";
/** A `menisk run` that no process of this machine is: what a job of another view looks like from here. */
const UNSEEN: ProcessIdentity = { pid: 2 ** 30, born: "first-boot:100" };

let folder: string;
let path: string;
let store: StoredQueue;
let view: Mock<System["view"]>;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  path = join(folder, "queue.db");
  view = spyOn(system, "view").mockReturnValue(HERE);
  store = openQueue(path, simulatedProcess());
});
afterEach(() => {
  view.mockRestore();
  store.close();
  rmSync(folder, { recursive: true });
});

/** What the program does from now on, it does in this view, undefined for one that cannot tell it. */
const from = (seen: string | undefined) => view.mockReturnValue(seen);

/** A heavy job that runs, with its container and a stop under way. */
function running(run: ProcessIdentity = UNSEEN): void {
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

const rows = () => inReadAct(store, () => storedJobs(store));
const pids = () => rows().map(({ pid }) => pid);

/** One poll of this `menisk run`, which arrives with a heavy job and a start of the boot `boot`. */
async function arrive(boot?: string) {
  const arrival = await arrivalOf();
  const born = boot === undefined ? arrival.job.born : `${boot}:200`;
  const asking = {
    store,
    arrival: { ...arrival, job: { ...arrival.job, born, defaultCost: HEAVY } },
    key: null,
    read: () => SENSED,
    describe: () => "",
  };
  return testActs().run("runPoll", (act) => poll(act, asking));
}

const status = () => testActs().run("status", (act) => settledView(store, act));
const shown = (view: { status: { lanes: { running: { pid: number }[] }[] } }) =>
  view.status.lanes.flatMap((lane) => lane.running.map(({ pid }) => pid));

describe("a row of another view", () => {
  beforeEach(() => {
    from(THERE);
    running();
    from(HERE);
  });

  test("survives a poll, which neither counts it nor frees it", async () => {
    expect(await arrive()).toMatchObject({ outcome: "started" });
    from(THERE);
    expect(pids()).toEqual([UNSEEN.pid]);
    expect(containerRows(path)).toHaveLength(1);
  });

  // A container of systemd-nspawn or LXC reads a boot id of its own on the kernel of its host.
  test("survives the entry of a run whose start names another boot", async () => {
    await arrive("another-boot");
    from(THERE);
    expect(pids()).toEqual([UNSEEN.pid]);
    expect(containerRows(path)).toHaveLength(1);
  });

  test("survives a status and its sweep, and is shown by neither screen", async () => {
    expect(shown(await status())).toEqual([]);
    expect(testActs().run("live", (act) => seenView(store, act)).running).toEqual([]);
    from(THERE);
    expect(pids()).toEqual([UNSEEN.pid]);
    expect(containerRows(path)).toHaveLength(1);
    expect(inReadAct(store, () => store.jobs.stops().size)).toBe(1);
  });

  test("is not given by the reader of a command that writes nothing", () => {
    const reader = openReading(path, simulatedProcess(), "none");
    expect(inReadAct(reader, () => reader.jobs.running())).toEqual([]);
    from(THERE);
    expect(inReadAct(reader, () => reader.jobs.running())).toHaveLength(1);
    reader.close();
  });

  test("takes no write by its run: no stop, no command, no leaving", () => {
    from(THERE);
    const before = rows();
    from(HERE);
    const answers = inAct(store, () => {
      store.jobs.holdFor(UNSEEN, { pid: 1, born: "other" });
      store.jobs.leave(UNSEEN);
      return {
        row: store.jobs.rowStop(UNSEEN),
        kept: store.jobs.keepStop(UNSEEN, { asked: clock.now(), killDue: null, found: [] }),
      };
    });
    expect(answers).toEqual({ row: undefined, kept: false });
    from(THERE);
    expect(rows()).toEqual(before);
  });

  // Two sandboxes can give two runs the same pid and the same start tick.
  test("is not taken for the one of a run of the same pid and start here", () => {
    running();
    inAct(store, () => store.jobs.leave(UNSEEN));
    expect(pids()).toEqual([]);
    from(THERE);
    expect(pids()).toEqual([UNSEEN.pid]);
  });
});

test("a view judges its own rows as before: an ended job is freed by its status", async () => {
  running();
  await status();
  expect(pids()).toEqual([]);
  expect(containerRows(path)).toEqual([]);
});

test("a row with no view, of an older menisk or of a program that tells none, is judged by all", async () => {
  from(undefined);
  running();
  from(HERE);
  expect(pids()).toEqual([UNSEEN.pid]);
  await status();
  expect(pids()).toEqual([]);
});

test("a program that cannot tell its view judges every row, as before", async () => {
  from(THERE);
  running();
  from(undefined);
  await status();
  from(THERE);
  expect(pids()).toEqual([]);
});

test("a file of an older menisk, with no view yet, is read whole and upgraded with rows that have none", () => {
  running();
  const older = new Database(path);
  older.run("alter table job drop column view");
  older.close();
  from(THERE);
  const reader = openReading(path, simulatedProcess(), "none");
  expect(inReadAct(reader, () => reader.jobs.running())).toHaveLength(1);
  reader.close();
  const upgrading = openQueue(path, simulatedProcess());
  expect(inReadAct(upgrading, () => storedJobs(upgrading))).toHaveLength(1);
  upgrading.close();
});

test("a job is written with the view that this system tells", () => {
  view.mockRestore();
  const mine = system.view();
  expect(mine).toBeDefined();
  inAct(store, () => store.jobs.add(newJob()));
  const file = new Database(path, { readonly: true });
  expect(file.query("select view from job").all()).toEqual([{ view: mine }]);
  file.close();
});
