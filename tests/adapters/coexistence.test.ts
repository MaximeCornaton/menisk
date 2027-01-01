import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openQueue, openReading } from "../../src/adapters/queue/queue-store.ts";
import { stepDue } from "../../src/domain/end-of-place.ts";
import type { NewJob } from "../../src/domain/stored-queue.ts";
import {
  containerRows,
  EVER,
  inAct,
  inReadAct,
  NOWHERE,
  ORIGIN,
  readingAt,
  shownAs,
  simulatedProcess,
  spanOf,
  storedJobs,
  taskFor,
  taskNamed,
} from "../support.ts";
import { Menisk0196 } from "./queue-store-0196.ts";
import { OldMenisk } from "./queue-store-v1.ts";

// The installed menisk is replaced one process at a time: dozens of the old one and the new one
// use the same ~/.menisk/queue.db, in both directions, for as long as the old ones live.

let folder: string;
let path: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "menisk-"));
  path = join(folder, "queue.db");
});
afterEach(() => rmSync(folder, { recursive: true }));

/** The identity every job of these tests has, the old one's included. */
const OLD_RUN = { pid: 1, born: "then" };
const job = (task: string): NewJob => ({
  pid: 1,
  born: "then",
  session: 100,
  class: "tests",
  task: taskNamed(task),
  line: shownAs(["run"]),
  folder: "/",
  content: null,
  priority: false,
  defaultCost: 1,
  weight: 1,
  timeout: 30,
  queuedAt: ORIGIN.wall + 10,
  queuedAwake: ORIGIN.awake + 10,
});

const ended = (task: string) => ({
  task: taskNamed(task),
  session: 100,
  class: "tests",
  outcome: "passed" as const,
  waited: spanOf(5_000, 5),
  ran: spanOf(100_000, 100),
  peak: 0.4,
  estimate: 0.5,
  strain: null,
  peakedAwake: null,
  pressureAtStart: null,
  processor: null,
});

test("the weight of a job lies where an older menisk reads the cost its caller gave, and it has none to give", () => {
  const old = new OldMenisk(path);
  const byOld = old.queue("by old", 10);
  const fresh = openQueue(path, simulatedProcess());
  const byNew = inAct(fresh, () => fresh.jobs.add({ ...job("by new"), weight: 9 }));
  expect(old.db.query("select given_cost as cost from job where id = ?").get(byNew)).toEqual({
    cost: 9,
  });
  expect(inAct(fresh, () => fresh.jobs.waiting().map((one) => [one.id, one.weight]))).toEqual([
    [byOld, null],
    [byNew, 9],
  ]);
  old.close();
  fresh.close();
});

test("a queue no writer of this version has opened is read, and has no refusal", () => {
  new OldMenisk(path).close();
  const reader = openReading(path, simulatedProcess(), "none");
  expect(inReadAct(reader, () => reader.turns.refusals())).toEqual([]);
  reader.close();
});

test("an old process writes after the new one changed the file", () => {
  const old = new OldMenisk(path);
  const id = old.queue("old task", 10);
  old.start(id, 20);

  const fresh = openQueue(path, simulatedProcess());
  inAct(fresh, () => fresh.history.remember(ended("new task"), Date.now()));
  // The old schema runs again on a file that holds a table it does not know.
  const later = new OldMenisk(path);
  later.finish(id, "old task", 2, true, "content");
  later.finish(later.queue("old task", 30), "old task", 2, true);

  expect(inAct(fresh, () => fresh.runs.past("old task").own)).toEqual([
    { peak: 2, showsNeed: true },
    { peak: 2, showsNeed: true },
  ]);
  expect(inAct(fresh, () => fresh.passes.hasPassed("content", 6))).toBe(true);
  expect(inAct(fresh, () => fresh.history.finishedIn(EVER))).toHaveLength(1);
  for (const one of [old, later]) one.close();
  fresh.close();
});

test("a job queued by the old one is started and finished by the new one, and the reverse", () => {
  const old = new OldMenisk(path);
  const fresh = openQueue(path, simulatedProcess());
  const byOld = old.queue("by old", 10);
  const byNew = inAct(fresh, () => fresh.jobs.add(job("by new")));

  const byNewText = taskNamed("by new").text;
  expect(inAct(fresh, () => fresh.jobs.waiting().map((one) => one.task))).toEqual([
    "by old",
    byNewText,
  ]);
  expect(old.waiting().map((one) => one.task)).toEqual(["by old", byNewText]);
  inAct(fresh, () => fresh.jobs.start(byOld, 1, readingAt(20)));
  old.start(byNew, 21);
  expect(old.running().map((one) => one.id)).toEqual([byOld, byNew]);
  expect(inAct(fresh, () => fresh.jobs.running().map((one) => one.id))).toEqual([byOld, byNew]);

  inAct(fresh, () => {
    fresh.jobs.remove(byOld);
    fresh.runs.saveRun(taskNamed("by old"), { peak: 1, showsNeed: true });
    fresh.history.remember(ended("by old"), Date.now());
  });
  old.finish(byNew, "by new", 2, true);
  expect(old.runs(taskNamed("by old").text)).toEqual([{ peak: 1, passed: 1 }]);
  expect(inAct(fresh, () => fresh.runs.past("by new").own)).toEqual([{ peak: 2, showsNeed: true }]);
  expect(inAct(fresh, () => storedJobs(fresh))).toEqual([]);
  old.close();
  fresh.close();
});

test("the old one still keeps 10 runs per command, and the new one does not lose its history to it", () => {
  const fresh = openQueue(path, simulatedProcess());
  inAct(fresh, () => fresh.history.remember(ended("task"), Date.now()));
  const old = new OldMenisk(path);
  for (let n = 0; n < 12; n++) old.finish(old.queue("task", n), "task", n, true);
  expect(old.runs("task")).toHaveLength(10);
  expect(inAct(fresh, () => fresh.history.finishedIn(EVER))).toHaveLength(1);
  old.close();
  fresh.close();
});

test("a new file opened by the new one is read by the old one", () => {
  const fresh = openQueue(path, simulatedProcess());
  inAct(fresh, () => fresh.history.remember(ended("task"), Date.now()));
  fresh.close();
  const old = new OldMenisk(path);
  expect(old.waiting()).toEqual([]);
  old.close();
});

test("a history written before the session table is completed by the new one, and the old one goes on", () => {
  const before = new Database(path);
  before.run(`create table history (
    id integer primary key autoincrement, at integer not null, task text not null,
    class text not null, lane text not null, outcome text not null,
    waited integer not null, ran integer, peak real, estimate real not null) strict`);
  before.run(
    `insert into history (at, task, class, lane, outcome, waited, estimate) values (${Date.now()}, 't', 'c', 'small', 'passed', 0, 1)`,
  );
  before.close();
  const fresh = openQueue(path, simulatedProcess());
  inAct(fresh, () => fresh.history.remember(ended("new task"), Date.now()));
  const old = new OldMenisk(path);
  old.finish(old.queue("old task", 1), "old task", 2, true);
  expect(inAct(fresh, () => fresh.history.finishedIn(EVER))).toHaveLength(2);
  old.close();
  fresh.close();
});

test("a history written before the strain table gets it from the new one at its first write, and the old one goes on", () => {
  const before = new Database(path);
  before.run(`create table history (
    id integer primary key autoincrement, at integer not null, task text not null,
    class text not null, lane text not null, outcome text not null,
    waited integer not null, ran integer, peak real, estimate real not null) strict`);
  before.run(
    "create table history_session (id integer primary key, session integer not null) strict",
  );
  before.close();
  const fresh = openQueue(path, simulatedProcess());
  const strain = { above: 90_000, pressureAtPeak: "warning" } as const;
  inAct(fresh, () => fresh.history.remember({ ...ended("new task"), strain }, Date.now()));
  const old = new OldMenisk(path);
  old.finish(old.queue("old task", 1), "old task", 2, true);
  expect(inAct(fresh, () => fresh.history.finishedIn(EVER))).toHaveLength(1);
  const read = new Database(path, { readonly: true });
  expect(read.query("select above, pressure from history_strain").all()).toEqual([
    { above: 90_000, pressure: "warning" },
  ]);
  read.close();
  old.close();
  fresh.close();
});

test("a history written before the processor table gets it from the new one at its first write, and the old one goes on", () => {
  const before = new Database(path);
  before.run(`create table history (
    id integer primary key autoincrement, at integer not null, task text not null,
    class text not null, lane text not null, outcome text not null,
    waited integer not null, ran integer, peak real, estimate real not null) strict`);
  before.run(
    "create table history_session (id integer primary key, session integer not null) strict",
  );
  before.run(
    "create table history_strain (id integer primary key, above integer not null, pressure text) strict",
  );
  before.run("create table history_start (id integer primary key, pressure text not null) strict");
  before.close();
  const fresh = openQueue(path, simulatedProcess());
  inAct(fresh, () => fresh.history.remember({ ...ended("new task"), processor: 700 }, Date.now()));
  const old = new OldMenisk(path);
  old.finish(old.queue("old task", 1), "old task", 2, true);
  expect(inAct(fresh, () => fresh.history.finishedIn(EVER))).toHaveLength(1);
  const read = new Database(path, { readonly: true });
  expect(read.query("select used from history_processor").all()).toEqual([{ used: 700 }]);
  read.close();
  old.close();
  fresh.close();
});

test("a reader reads a missing awake column as unknown, in every list, whatever wrote the file", () => {
  const old = new OldMenisk(path);
  const running = old.queue("running", 10);
  old.start(running, 11);
  old.queue("waiting", 12);
  old.close();
  const upgraded = openQueue(path, simulatedProcess());
  inAct(upgraded, () => storedJobs(upgraded));
  upgraded.close();
  // What a file has when an older menisk made its tables after the others were upgraded.
  const db = new Database(path);
  for (const column of ["queued_awake", "started_awake"])
    db.run(`alter table job drop column ${column}`);
  db.run(
    `create table history (
      id integer primary key autoincrement, at integer not null, task text not null,
      class text not null, lane text not null, outcome text not null,
      waited integer not null, ran integer, peak real, estimate real not null) strict`,
  );
  db.run("create table history_session (id integer primary key, session integer not null) strict");
  db.run(
    `insert into history (at, task, class, lane, outcome, waited, ran, estimate) values (${Date.now()}, 't', 'c', 'small', 'passed', 7, 9, 1)`,
  );
  db.run("insert into history_session values (1, 100)");
  db.close();
  const reader = openReading(path, simulatedProcess(), "none");
  inReadAct(reader, () => {
    expect(storedJobs(reader).map((one) => [one.task, one.queuedAwake, one.startedAwake])).toEqual([
      ["running", null, null],
      ["waiting", null, null],
    ]);
    expect(reader.jobs.waiting().map((one) => one.queuedAwake)).toEqual([null]);
    expect(reader.jobs.running().map((one) => one.startedAwake)).toEqual([null]);
    expect(reader.history.finishedIn(EVER)).toMatchObject([
      { waited: spanOf(7, null), ran: spanOf(9, null) },
    ]);
    expect(reader.history.finishedSteps(EVER, 5).get(100)).toMatchObject([
      { ran: spanOf(9, null) },
    ]);
  });
  reader.close();
});

test("a reader with the awake clock reads the calendar of a row that a machine without it wrote", () => {
  const fresh = openQueue(path, simulatedProcess());
  inAct(fresh, () =>
    fresh.history.remember(
      { ...ended("unread"), waited: spanOf(5_000, null), ran: spanOf(100_000, null) },
      Date.now(),
    ),
  );
  fresh.close();
  const reader = openReading(path, simulatedProcess(), "none");
  expect(inReadAct(reader, () => reader.history.finishedIn(EVER))).toMatchObject([
    { waited: spanOf(5_000, null), ran: spanOf(100_000, null) },
  ]);
  reader.close();
});

test("the table of the update check is one the old one does not know, and neither touches the other", () => {
  const old = new OldMenisk(path);
  const id = old.queue("old task", 10);
  const fresh = openQueue(path, simulatedProcess());
  inAct(fresh, () => fresh.updates.saveUpdateCheck(1000, "0.3.0"));
  inAct(fresh, () => fresh.updates.saveUpdateCheck(2000, null));
  // The old one runs all of its statements on a file that holds the table.
  old.start(id, 20);
  old.finish(id, "old task", 2, true, "content");
  old.finish(old.queue("old task", 30), "old task", 2, true);
  expect(old.runs("old task")).toHaveLength(2);
  expect(inAct(fresh, () => fresh.updates.updateCheck())).toEqual({
    askedAt: 2000,
    latest: "0.3.0",
  });
  expect(inAct(fresh, () => fresh.runs.past("old task").own)).toHaveLength(2);
  old.close();
  fresh.close();
});

test("a queue written by the old one only gets the table when the new one asks for it", () => {
  const old = new OldMenisk(path);
  old.finish(old.queue("old task", 10), "old task", 2, true);
  old.close();
  const fresh = openQueue(path, simulatedProcess());
  expect(inAct(fresh, () => fresh.updates.updateCheck())).toBeUndefined();
  inAct(fresh, () => fresh.updates.saveUpdateCheck(5, "1.0.0"));
  const again = new OldMenisk(path);
  expect(again.runs("old task")).toHaveLength(1);
  again.close();
  fresh.close();
});

test("the table of the mode is one the old one does not know, and it works with it beside", () => {
  const old = new OldMenisk(path);
  const id = old.queue("old task", 10);
  const fresh = openQueue(path, simulatedProcess());
  expect(inAct(fresh, () => fresh.mode.chosenMode())).toBeUndefined();
  inAct(fresh, () => fresh.mode.chooseMode("full", 15));
  old.start(id, 20);
  old.finish(id, "old task", 2, true, "content");
  old.finish(old.queue("old task", 30), "old task", 2, true);
  expect(old.runs("old task")).toHaveLength(2);
  expect(inAct(fresh, () => fresh.mode.chosenMode())).toEqual({ mode: "full", chosenAt: 15 });
  old.close();
  fresh.close();
});

const held = (command = { pid: 7, born: "then" }) => ({
  container: { kind: "session" as const, id: 7, born: "then" },
  wrapper: { pid: 1, born: "then" },
  command,
  startedAt: 20,
});

test("the table of the containers is one the old one does not know, and it works with it beside", () => {
  const fresh = openQueue(path, simulatedProcess());
  const id = inAct(fresh, () => fresh.jobs.add(job("by new")));
  inAct(fresh, () => {
    fresh.jobs.start(id, 1, readingAt(20));
    fresh.jobs.holdContainer(held());
  });
  const old = new OldMenisk(path);
  const byOld = old.queue("by old", 30);
  old.start(byOld, 31);
  expect(old.running().map((one) => one.id)).toEqual([id, byOld]);
  old.finish(byOld, "by old", 1, true);
  expect(inAct(fresh, () => storedJobs(fresh).map((one) => one.container !== null))).toEqual([
    true,
  ]);
  old.close();
  fresh.close();
});

test("a job that the old one ended leaves a row that the new one forgets, and stops nothing", () => {
  const fresh = openQueue(path, simulatedProcess());
  const id = inAct(fresh, () => fresh.jobs.add(job("by new")));
  inAct(fresh, () => {
    fresh.jobs.start(id, 1, readingAt(20));
    fresh.jobs.holdContainer(held());
  });
  // An old menisk frees the place of a job whose wrapper died, as it did, and knows nothing of the row.
  const old = new OldMenisk(path);
  old.finish(id, "by new", 1, false);
  expect(inAct(fresh, () => storedJobs(fresh))).toEqual([]);
  expect(containerRows(path)).toHaveLength(1);
  inAct(fresh, () => fresh.jobs.forgetOrphanContainers());
  expect(containerRows(path)).toEqual([]);
  old.close();
  fresh.close();
});

test("a job that a new one started before the table existed in this one has no container", () => {
  const old = new OldMenisk(path);
  const id = old.queue("old", 10);
  old.start(id, 11);
  const fresh = openQueue(path, simulatedProcess());
  expect(inAct(fresh, () => storedJobs(fresh).map((one) => one.container))).toEqual([null]);
  old.close();
  fresh.close();
});

test("a run the old one writes has no kind: it stays its own, and teaches no command like it", () => {
  const task = taskFor(["scripts/lint.sh", "a.ts"], NOWHERE);
  const like = taskFor(["scripts/lint.sh", "b.ts"], NOWHERE);
  const fresh = openQueue(path, simulatedProcess());
  inAct(fresh, () => fresh.runs.saveRun(task, { peak: 1, showsNeed: true }));
  const old = new OldMenisk(path);
  old.finish(old.queue(task.text, 1), task.text, 7, true);
  expect(inAct(fresh, () => fresh.runs.past(like.text))).toEqual({
    own: [],
    behind: [],
    alike: [{ peak: 1, showsNeed: true }],
  });
  expect(inAct(fresh, () => fresh.runs.past(task.text).own)).toHaveLength(2);
  expect(old.runs(task.text)).toHaveLength(2);
  old.close();
  fresh.close();
});

const columnsOf = (table: string) => {
  const db = new Database(path);
  const names = db
    .query<{ name: string }, [string]>("select name from pragma_table_info(?)")
    .all(table)
    .map(({ name }) => name);
  db.close();
  return names;
};

test("the awake columns are added to the file of an older menisk, which has none, and its jobs have no awake stamp", () => {
  const old = new OldMenisk(path);
  const byOld = old.queue("by old", 10);
  old.start(byOld, 20);
  const fresh = openQueue(path, simulatedProcess());
  expect(inAct(fresh, () => fresh.jobs.running())).toMatchObject([
    { id: byOld, queuedAwake: null, startedAwake: null },
  ]);
  expect(columnsOf("job")).toEqual(expect.arrayContaining(["queued_awake", "started_awake"]));
  expect(columnsOf("job_stop")).toEqual(
    expect.arrayContaining(["term_awake", "kill_awake", "found"]),
  );
  // The older one goes on, with the columns it does not know in the table.
  const again = old.queue("again", 30);
  expect(old.waiting().map((one) => one.id)).toEqual([again]);
  old.close();
  fresh.close();
});

/** What v0.9.0 and older make of the stop of an abandoned job: its table, and the statements of its two steps. */
const STOP_080 = `create table job_stop (
  job_id integer primary key, term_at integer not null, kill_at integer, term_awake integer) strict`;
const TERM_080 = "insert into job_stop (job_id, term_at, term_awake) values (?, ?, ?)";
const KILL_080 = "update job_stop set kill_at = ? where job_id = ?";

test("a stop that v0.9.0 or an older version began has nothing it found: a look of this version goes on with it and writes down what it finds", () => {
  const GRACE = 10;
  const older = new OldMenisk(path);
  older.db.run(STOP_080);
  const stopping = older.queue("by old", 10);
  const { wall, awake } = ORIGIN;
  older.db.query(TERM_080).run(stopping, wall, awake);
  const asked = { wall, awake };
  // A screen reads it before anything of this version has written to the file.
  const reading = openReading(path, simulatedProcess(), "none");
  expect(inReadAct(reading, () => reading.jobs.stops())).toEqual(
    new Map([[stopping, { asked, killDue: null, found: [] }]]),
  );
  reading.close();
  const fresh = openQueue(path, simulatedProcess());
  const found = [{ pid: 7, born: "boot:7" }];
  expect(
    stepDue(
      inAct(fresh, () => fresh.jobs.stops().get(stopping)),
      readingAt(1),
      GRACE,
    ),
  ).toBeUndefined();
  inAct(fresh, () => fresh.jobs.keepStop(OLD_RUN, { asked: readingAt(1), killDue: null, found }));
  // The older one forces it: the calendar tells the last wait of a force that has no awake stamp.
  older.db.query(KILL_080).run(wall + GRACE, stopping);
  expect(inAct(fresh, () => fresh.jobs.stops())).toEqual(
    new Map([[stopping, { asked, killDue: { wall: wall + GRACE, awake: null }, found }]]),
  );
  fresh.close();
  older.close();
});

/** The insert of a row of history as v0.13.1 runs it, frozen: it knows no `peaked_awake`. */
const HISTORY_0131 = `insert into history (at, task, class, lane, outcome, waited, waited_awake, ran, ran_awake, peak, estimate)
  values (3, 't', 'c', 'small', 'passed', 1, 1, 2, 2, 1, 1)`;

test("the instant of the peak is a column an older menisk neither knows nor needs, on a file both write", () => {
  const older = new Database(path);
  older.run(`create table history (
    id integer primary key autoincrement, at integer not null, task text not null,
    class text not null, lane text not null, outcome text not null,
    waited integer not null, ran integer, peak real, estimate real not null,
    waited_awake integer, ran_awake integer) strict`);
  const fresh = openQueue(path, simulatedProcess());
  inAct(fresh, () => fresh.history.remember({ ...ended("new task"), peakedAwake: 40 }, 2));
  older.run(HISTORY_0131);
  expect(older.query("select peaked_awake as peaked from history order by at").all()).toEqual([
    { peaked: 40 },
    { peaked: null },
  ]);
  older.close();
  fresh.close();
});

test("a history of an older menisk has no awake time: it is read as unknown, and a write completes it", () => {
  const before = new Database(path);
  before.run(`create table history (
    id integer primary key autoincrement, at integer not null, task text not null,
    class text not null, lane text not null, outcome text not null,
    waited integer not null, ran integer, peak real, estimate real not null) strict`);
  before.run(
    "insert into history (at, task, class, lane, outcome, waited, ran, estimate) values (1, 't', 'c', 'small', 'passed', 7, 9, 1)",
  );
  before.close();
  const fresh = openQueue(path, simulatedProcess());
  expect(inAct(fresh, () => fresh.history.finishedIn(EVER))).toMatchObject([
    { waited: spanOf(7, null), ran: spanOf(9, null) },
  ]);
  inAct(fresh, () => fresh.history.remember(ended("new task"), 2));
  expect(columnsOf("history")).toEqual(expect.arrayContaining(["waited_awake", "ran_awake"]));
  expect(inAct(fresh, () => fresh.history.finishedIn(EVER))).toMatchObject([
    { waited: spanOf(7, null), ran: spanOf(9, null) },
    { waited: spanOf(5_000, 5), ran: spanOf(100_000, 100) },
  ]);
  fresh.close();
});

/** What the new one writes of a wait: the date of a session and a refusal. */
const HELD = { session: 100, commandId: "build", weight: 9 };
const STAMP = { wall: ORIGIN.wall, awake: ORIGIN.awake };

// A session dated apart by each would be before the other for each: both would wait for ever.
test("0.19.6 and the new one read the same dates and refusals of its large jobs, and its small ones are left as they are", () => {
  const older = new Menisk0196(path);
  for (const lane of ["small", "large"] as const) {
    older.serve(lane, 100, lane === "small" ? 15 : 10);
    older.refuse(lane, 100, 10);
  }
  const fresh = openQueue(path, simulatedProcess());
  const read = () =>
    inAct(fresh, () => [
      fresh.turns.servedAt(100),
      fresh.turns.refusals().map((one) => one.weight),
    ]);
  expect(read()).toEqual([10, [9]]);
  inAct(fresh, () => {
    fresh.turns.serve(100, 20);
    fresh.turns.endRefusal(HELD);
    fresh.turns.serve(200, 30);
    fresh.turns.keepRefusal({ ...HELD, session: 200, since: STAMP, seen: STAMP });
  });
  expect([older.servedAt("large", 100), older.servedAt("large", 200)]).toEqual([20, 30]);
  expect(older.servedAt("small", 100)).toBe(15);
  expect(older.kept()).toEqual([
    [
      { lane: "large", session: 100 },
      { lane: "large", session: 200 },
      { lane: "small", session: 100 },
    ],
    [
      { lane: "large", session: 200 },
      { lane: "small", session: 100 },
    ],
  ]);
  older.close();
  fresh.close();
});

test("a file that no older menisk wrote has the dates and refusals that its read-only views read", () => {
  const fresh = openQueue(path, simulatedProcess());
  inAct(fresh, () => fresh.turns.serve(100, 20));
  const reader = openReading(path, simulatedProcess(), "none");
  expect(
    inReadAct(reader, () => [reader.turns.servedAt(100), reader.turns.refusals().length]),
  ).toEqual([20, 0]);
  fresh.close();
  reader.close();
});

test("a row of history of the new one is of the large lane for 0.19.6, and the row of 0.19.6 is read back", () => {
  const fresh = openQueue(path, simulatedProcess());
  inAct(fresh, () => fresh.history.remember(ended("new task"), 2));
  const older = new Menisk0196(path);
  older.remember(3);
  expect(older.history()).toEqual([
    { class: "tests", lane: "large", outcome: "passed", waited: 5_000 },
    { class: "c", lane: "small", outcome: "passed", waited: 7 },
  ]);
  expect(inAct(fresh, () => fresh.history.finishedIn(EVER)).map((row) => row.class)).toEqual([
    "tests",
    "c",
  ]);
  older.close();
  fresh.close();
});
