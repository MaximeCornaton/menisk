import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runEach, StrayBusy } from "../../src/adapters/connections.ts";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { commandIdOf } from "../../src/adapters/queue/jobs.ts";
import { ANNEX_TABLES, QUEUE_SCHEMA } from "../../src/adapters/queue/queue-schema.ts";
import { openQueue, openReading } from "../../src/adapters/queue/queue-store.ts";
import { ALIKE_RUNS } from "../../src/adapters/queue/runs.ts";
import { readRuns } from "../../src/app/read-runs.ts";
import { stepDue } from "../../src/domain/end-of-place.ts";
import {
  estimate,
  PASSES_TO_TRUST,
  type Past,
  REMEMBERED_RUNS,
} from "../../src/domain/estimate.ts";
import { memoryWatch } from "../../src/domain/memory-watch.ts";
import type { Lane } from "../../src/domain/queue.ts";
import type { Window } from "../../src/domain/retention.ts";
import type { NewJob, StoredQueue } from "../../src/domain/stored-queue.ts";
import { DAY, HOUR } from "../../src/domain/units.ts";
import {
  awakeSpan,
  containerRows,
  EVER,
  inAct,
  inReadAct,
  ORIGIN,
  readingAt,
  remembered,
  shownAs,
  simulatedProcess,
  spanOf,
  stampedFrom,
  storedJobs,
  taskFor,
  taskNamed,
  testActs,
} from "../support.ts";
import { holdLock } from "./holder.ts";
import { leaveHotJournal } from "./hot-journal.ts";
import { onEachQuery } from "./queries.ts";
import { OldMenisk, SCHEMA_V1 } from "./queue-store-v1.ts";

/** The runs of a task as the hook reads them: its own reading of the file, in the act `hook`. */
const runsOf = (path: string, task: string) =>
  testActs().run("hook", (act) =>
    readRuns(() => openReading(path, simulatedProcess(), "try again"), act, task),
  );

/**
 * A line of a query plan that reads one row by its id, or starts where a bound on the id or the time says. An equality
 * on another column is no bound: it reads all the rows that hold the value, however old.
 */
const BOUNDED_SEARCH = /^SEARCH .*\((rowid=\?|.*\b(id|rowid|at)>\?.*)\)$/;
/** A line of a plan on the schema itself, which is as small as the program that made it. */
const SCHEMA_READ = /sqlite_(master|schema)|pragma_/;

const NOTHING: Past = { own: [], behind: [], alike: [] };
const HERE = { repository: "/r/.git", folder: "" };
const lint = (...files: string[]) => taskFor(["scripts/lint.sh", ...files], HERE);
const lintText = (...files: string[]) => lint(...files).text;

let store: StoredQueue;
beforeEach(() => {
  store = openQueue(":memory:", simulatedProcess());
});
afterEach(() => store.close());

const job = (given: Partial<NewJob> = {}): NewJob => ({
  pid: 1,
  born: "then",
  session: 100,
  class: "tests",
  task: taskNamed("run tests here"),
  line: shownAs(["run", "tests"]),
  folder: "/",
  content: null,
  priority: false,
  defaultCost: 4,
  weight: 4,
  timeout: 30,
  queuedAt: ORIGIN.wall + 10,
  queuedAwake: ORIGIN.awake + 10,
  ...given,
});

/** A store on a file, so that a test can read its tables, or change what an older menisk would have written. */
function filed(body: (file: StoredQueue, path: string) => void) {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const path = join(folder, "queue.db");
  const file = openQueue(path, simulatedProcess());
  try {
    body(file, path);
  } finally {
    file.close();
    rmSync(folder, { recursive: true });
  }
}

describe("jobs", () => {
  test("a run takes out its own row, told by its pid and its start, and no other's", () => {
    const run = { pid: job().pid, born: job().born };
    const others = [{ born: "another run" }, { pid: run.pid + 1 }].map((other) =>
      inAct(store, () => store.jobs.add(job(other))),
    );
    inAct(store, () => store.jobs.add(job()));
    inAct(store, () => store.jobs.leave(run));
    expect(inAct(store, () => storedJobs(store).map((row) => row.id))).toEqual(others);
  });

  test("what a run writes goes on its own row, told by its pid and its start, and nowhere when it has none", () => {
    filed((file, path) => {
      const run = job();
      const [, , own = 0] = [{ born: "another run" }, { pid: run.pid + 1 }, {}].map((other) =>
        inAct(file, () => file.jobs.add(job(other))),
      );
      const command = { pid: run.pid + 2, born: "command" };
      const write = () =>
        inAct(file, () => {
          file.jobs.holdFor(run, command);
          file.jobs.holdContainer({
            container: { kind: "session", id: command.pid, born: command.born },
            wrapper: run,
            command,
            startedAt: ORIGIN.wall,
          });
          file.jobs.keepStop(run, { asked: ORIGIN, killDue: null, found: [] });
        });
      const written = () => ({
        ...inAct(file, () => ({
          commands: storedJobs(file).flatMap((row) => (row.command ? [row.id] : [])),
          stops: [...file.jobs.stops().keys()],
        })),
        containers: containerRows(path).map((one) => one.jobId),
      });
      write();
      expect(written()).toEqual({ commands: [own], containers: [own], stops: [own] });
      inAct(file, () => file.jobs.remove(own));
      write();
      expect(written()).toEqual({ commands: [], containers: [], stops: [] });
    });
  });

  test("a job waits, runs, then leaves", () => {
    const id = inAct(store, () => store.jobs.add(job({ priority: true })));
    expect(inAct(store, () => store.jobs.waiting())).toEqual([
      {
        ...job({ priority: true }),
        task: job().task.text,
        line: job().line.text,
        commandId: commandIdOf(job().task.text),
        id,
        startedAt: null,
        startedAwake: null,
        command: null,
        container: null,
      },
    ]);
    expect(inAct(store, () => store.jobs.running())).toEqual([]);

    inAct(store, () => store.jobs.start(id, 3, readingAt(20)));
    expect(inAct(store, () => store.jobs.waiting())).toEqual([]);
    expect(inAct(store, () => store.jobs.running())).toMatchObject([
      {
        id,
        cost: 3,
        startedAt: readingAt(20).wall,
        startedAwake: readingAt(20).awake,
        priority: true,
      },
    ]);
    inAct(store, () => store.jobs.holdFor(job(), { pid: 2, born: "later" }));
    expect(inAct(store, () => store.jobs.running())).toMatchObject([
      { id, command: { pid: 2, born: "later" } },
    ]);

    inAct(store, () => store.jobs.remove(id));
    expect(inAct(store, () => storedJobs(store))).toEqual([]);
  });

  test("a session is served lane by lane, and stays so when its job has left", () => {
    const first = inAct(store, () => store.jobs.add(job()));
    inAct(store, () => store.jobs.start(first, 4, readingAt(20)));
    inAct(store, () => store.turns.serve("large", 100, 20));
    inAct(store, () => store.jobs.remove(first));
    const servedAt = (lane: Lane, session: number) =>
      inAct(store, () => store.turns.servedAt(lane, session));
    expect(servedAt("large", 100)).toBe(20);
    expect(servedAt("small", 100)).toBeNull();
    expect(servedAt("large", 200)).toBeNull();
  });

  test("a refusal is kept with both clocks, by lane, session and command line, until it is ended", () => {
    const key = { lane: "large", session: 100, commandId: "build" } as const;
    const at = (ms: number) => ({ wall: readingAt(ms).wall, awake: readingAt(ms).awake });
    const refusals = () => inAct(store, () => store.turns.refusals());
    expect(refusals()).toEqual([]);
    inAct(store, () => store.turns.keepRefusal({ ...key, since: at(20), seen: at(20), weight: 4 }));
    const renewed = { ...key, since: at(20), seen: at(30), weight: 9.5 };
    inAct(store, () => store.turns.keepRefusal(renewed));
    expect(refusals()).toEqual([renewed]);
    for (const other of [{ lane: "small" }, { session: 200 }, { commandId: "test" }] as const) {
      inAct(store, () => store.turns.endRefusal({ ...key, ...other }));
    }
    expect(refusals()).toEqual([renewed]);
    inAct(store, () => store.turns.endRefusal(key));
    expect(refusals()).toEqual([]);
  });

  test("an id is never given twice, so it tells who came first", () => {
    const first = inAct(store, () => store.jobs.add(job()));
    inAct(store, () => store.jobs.remove(first));
    expect(inAct(store, () => store.jobs.add(job()))).toBeGreaterThan(first);
  });

  test("a deleted database is left for the new one, where no id comes again", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const onDisk = openQueue(join(folder, "queue.db"), simulatedProcess());
    const add = () => inAct(onDisk, () => onDisk.jobs.add(job()));
    const before = add();
    rmSync(join(folder, "queue.db"));
    expect(add).toThrow(NoAnswer);
    const after = add();
    expect(after).toBeGreaterThan(before);
    expect(inAct(onDisk, () => storedJobs(onDisk)).map(({ id }) => id)).toEqual([after]);
    onDisk.close();
    rmSync(folder, { recursive: true });
  });
});

test("a task whose runs all showed the need keeps the last 10", () => {
  inAct(store, () => store.runs.saveRun(taskNamed("other"), { peak: 99, showsNeed: false }));
  inAct(store, () => {
    for (let peak = 1; peak <= 12; peak++)
      store.runs.saveRun(taskNamed("tests"), { peak, showsNeed: true });
  });
  expect(
    inAct(store, () => store.runs.past(taskNamed("tests").text).own.map((run) => run.peak)),
  ).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  expect(inAct(store, () => store.runs.past(taskNamed("other").text)).own).toEqual([
    { peak: 99, showsNeed: false },
  ]);
});

describe("what is remembered of the runs", () => {
  const task = taskNamed("tests");
  const saved = (runs: number, peak: number, showsNeed: boolean, of = () => task) => {
    for (let run = 0; run < runs; run++)
      inAct(store, () => store.runs.saveRun(of(), { peak, showsNeed }));
  };
  const priced = (text: string, fallback: number, unknown = false) =>
    estimate(
      inAct(store, () => store.runs.past(text)),
      { fallback, given: null, unknown, ofWrapper: false },
    ).cost;

  test.each([
    ["a rule below the need", 0.7, 0.2],
    ["a rule above the need", 0.3, 4],
  ])("runs that show nothing never push out the ones trust rests on, under %s", (_, need, rule) => {
    saved(PASSES_TO_TRUST, need, true);
    saved(REMEMBERED_RUNS, 0.1, false);
    expect(priced(task.text, rule)).toBe(need);
    expect(inAct(store, () => store.runs.past(task.text)).own).toHaveLength(
      REMEMBERED_RUNS + PASSES_TO_TRUST,
    );
  });

  test("of the passes older than the last runs, the newest are kept, as many as trust rests on", () => {
    saved(1, 9, true);
    saved(PASSES_TO_TRUST, 1, true);
    saved(REMEMBERED_RUNS, 0.1, false);
    expect(priced(task.text, 0.2)).toBe(1);
    expect(inAct(store, () => store.runs.past(task.text)).own).toHaveLength(
      REMEMBERED_RUNS + PASSES_TO_TRUST,
    );
  });

  test("a command that grew and now fails raises its price", () => {
    saved(PASSES_TO_TRUST, 1, true);
    saved(REMEMBERED_RUNS, 6, false);
    expect(priced(task.text, 0.2)).toBe(6);
  });

  test("a command that shrank comes down after as many passes as are remembered", () => {
    saved(PASSES_TO_TRUST, 8, true);
    saved(REMEMBERED_RUNS - 1, 1, true);
    expect(priced(task.text, 0.2)).toBe(8);
    saved(1, 1, true);
    expect(priced(task.text, 0.2)).toBe(1);
  });

  test("a kind keeps its trust the same way", () => {
    let file = 0;
    const next = () => lint(`${++file}.ts`);
    saved(PASSES_TO_TRUST, 0.7, true, next);
    saved(REMEMBERED_RUNS, 0.1, false, next);
    expect(priced(lintText("new.ts"), 0.2, true)).toBe(0.7);
  });
});

describe("the runs of commands of one kind", () => {
  test("a run is read with the runs of the commands like it, not with those of another kind", () => {
    inAct(store, () => store.runs.saveRun(lint("a.ts"), { peak: 1, showsNeed: true }));
    inAct(store, () => store.runs.saveRun(lint("b.ts"), { peak: 2, showsNeed: true }));
    inAct(store, () => store.runs.saveRun(lint("a.ts", "b.ts"), { peak: 9, showsNeed: true }));
    inAct(store, () =>
      store.runs.saveRun(taskFor(["scripts/other.sh", "a.ts"], HERE), { peak: 8, showsNeed: true }),
    );
    expect(inAct(store, () => store.runs.past(lintText("c.ts")))).toEqual({
      own: [],
      behind: [],
      alike: [
        { peak: 2, showsNeed: true },
        { peak: 1, showsNeed: true },
      ],
    });
    expect(inAct(store, () => store.runs.past(lintText("a.ts"))).own).toEqual([
      { peak: 1, showsNeed: true },
    ]);
  });

  test("of a kind, the runs that are remembered are read, and none is forgotten for it", () => {
    for (let peak = 1; peak <= 12; peak++)
      inAct(store, () => store.runs.saveRun(lint(`${peak}.ts`), { peak, showsNeed: true }));
    const { alike } = inAct(store, () => store.runs.past(lintText("new.ts")));
    expect(alike.map((run) => run.peak)).toEqual(
      Array.from({ length: REMEMBERED_RUNS }, (_, at) => 12 - at),
    );
    expect(inAct(store, () => store.runs.past(lintText("1.ts"))).own).toEqual([
      { peak: 1, showsNeed: true },
    ]);
  });

  /** A queue as an older menisk left it: runs with no kind. */
  function oldFile(): { path: string; folder: string } {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const path = join(folder, "queue.db");
    const old = new OldMenisk(path);
    old.finish(old.queue(lintText("a.ts"), 1), lintText("a.ts"), 3, true);
    old.close();
    return { path, folder };
  }
  /** What SQLite says it reads for the kind of a run: a scan of the table, or one index. */
  const planOf = (path: string) => {
    const db = new Database(path, { readonly: true });
    const plan = db
      .query<{ detail: string }, []>(`explain query plan ${ALIKE_RUNS}`)
      .all()
      .map(({ detail }) => detail);
    db.close();
    return plan.join("\n");
  };
  const columnsOf = (path: string) => {
    const db = new Database(path, { readonly: true });
    const names = db
      .query<{ name: string }, []>("select name from pragma_table_info('run')")
      .all()
      .map(({ name }) => name);
    db.close();
    return names;
  };

  test("a reader of a queue made before the kind reads its runs, no kind, and changes nothing", () => {
    const { path, folder } = oldFile();
    const before = readFileSync(path);
    expect(runsOf(path, lintText("a.ts"))).toEqual({
      own: [{ peak: 3, showsNeed: true }],
      behind: [],
      alike: [],
    });
    expect(readFileSync(path).equals(before)).toBe(true);
    rmSync(folder, { recursive: true });
  });

  test("the writer that opens a queue made before the kind adds it, and keeps what was there", () => {
    const { path, folder } = oldFile();
    expect(columnsOf(path)).not.toContain("shape");
    const onDisk = openQueue(path, simulatedProcess());
    inAct(onDisk, () => undefined);
    expect(columnsOf(path)).toContain("shape");
    expect(planOf(path)).toContain("USING INDEX run_shape (shape=?)");
    inAct(onDisk, () => onDisk.runs.saveRun(lint("b.ts"), { peak: 1, showsNeed: true }));
    expect(inAct(onDisk, () => onDisk.runs.past(lintText("c.ts")))).toEqual({
      own: [],
      behind: [],
      alike: [{ peak: 1, showsNeed: true }],
    });
    expect(inAct(onDisk, () => onDisk.runs.past(lintText("a.ts"))).own).toEqual([
      { peak: 3, showsNeed: true },
    ]);
    expect(runsOf(path, lintText("c.ts")).alike).toEqual([{ peak: 1, showsNeed: true }]);
    onDisk.close();
    const again = openQueue(path, simulatedProcess());
    inAct(again, () => undefined);
    again.close();
    rmSync(folder, { recursive: true });
  });

  test("a queue made new has the column and its index", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const path = join(folder, "queue.db");
    const made = openQueue(path, simulatedProcess());
    inAct(made, () => undefined);
    made.close();
    expect(columnsOf(path)).toContain("shape");
    expect(planOf(path)).toContain("USING INDEX run_shape (shape=?)");
    rmSync(folder, { recursive: true });
  });

  test("only an upgrade step adds a column: every table the first schema made keeps its columns", () => {
    const columns = (make: (db: Database) => void) => {
      const db = new Database(":memory:", { strict: true });
      make(db);
      const names = db
        .query<{ table: string; column: string }, []>(
          `select m.name as "table", c.name as "column" from sqlite_master m, pragma_table_info(m.name) c
           where m.type = 'table' order by m.name, c.cid`,
        )
        .all();
      db.close();
      return names;
    };
    const first = columns((db) => db.run(SCHEMA_V1));
    const firstTables = new Set(first.map(({ table }) => table));
    const now = columns((db) => runEach(db, QUEUE_SCHEMA.create));
    expect(now.filter(({ table }) => firstTables.has(table))).toEqual(first);
  });

  test("a queue that stands in for none still answers, with the kind", () => {
    const empty = openQueue(
      join(tmpdir(), "menisk-no-such-queue", "queue.db"),
      simulatedProcess(),
      {
        create: false,
      },
    );
    expect(inAct(empty, () => empty.runs.past(lintText("a.ts")))).toEqual(NOTHING);
    inAct(empty, () => empty.runs.saveRun(lint("a.ts"), { peak: 1, showsNeed: true }));
    expect(inAct(empty, () => empty.runs.past(lintText("a.ts"))).own).toEqual([
      { peak: 1, showsNeed: true },
    ]);
    empty.close();
  });
});

test("the hook reads the runs of a task without creating the queue", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const path = join(folder, "queue.db");
  expect(runsOf(path, taskNamed("tests").text)).toEqual(NOTHING);
  expect(existsSync(path)).toBe(false);

  const onDisk = openQueue(path, simulatedProcess());
  inAct(onDisk, () => onDisk.runs.saveRun(taskNamed("tests"), { peak: 2, showsNeed: true }));
  onDisk.close();
  expect(runsOf(path, taskNamed("tests").text).own).toEqual([{ peak: 2, showsNeed: true }]);
  rmSync(folder, { recursive: true });
});

test("the hook does not wait for a writer past its act: the queue is busy, said for the hook", async () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const path = join(folder, "queue.db");
  const onDisk = openQueue(path, simulatedProcess());
  inAct(onDisk, () => onDisk.runs.saveRun(taskNamed("tests"), { peak: 2, showsNeed: true }));
  onDisk.close();
  const holder = await holdLock(path);
  try {
    expect(() => runsOf(path, taskNamed("tests").text)).toThrow(
      "the queue is busy, try again in a moment",
    );
  } finally {
    await holder.release();
    rmSync(folder, { recursive: true });
  }
});

test("a file with no table of runs is no history: read, nothing is made or written", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const path = join(folder, "queue.db");
  writeFileSync(path, "");
  expect(runsOf(path, taskNamed("tests").text)).toEqual(NOTHING);
  expect(statSync(path).size).toBe(0);

  const other = new Database(path);
  other.run("create table notes (id integer primary key)");
  other.close();
  const before = readFileSync(path);
  expect(runsOf(path, taskNamed("tests").text)).toEqual(NOTHING);
  expect(readFileSync(path).equals(before)).toBe(true);
  expect(readdirSync(folder)).toEqual(["queue.db"]);
  rmSync(folder, { recursive: true });
});

describe("a pass", () => {
  test("lives one day from the last time it was proven", () => {
    expect(inAct(store, () => store.passes.hasPassed("content", 0))).toBe(false);
    inAct(store, () => store.passes.savePass("content", 0));
    expect(inAct(store, () => store.passes.hasPassed("content", 23 * HOUR))).toBe(true);
    expect(inAct(store, () => store.passes.hasPassed("content", 24 * HOUR))).toBe(false);
    inAct(store, () => store.passes.savePass("content", 10 * HOUR));
    expect(inAct(store, () => store.passes.hasPassed("content", 33 * HOUR))).toBe(true);
  });

  test("is forgotten when asked", () => {
    inAct(store, () => store.passes.savePass("content", 0));
    inAct(store, () => store.passes.forgetPass("content"));
    expect(inAct(store, () => store.passes.hasPassed("content", 0))).toBe(false);
  });
});

// A busy met while taking the lock is no answer (tests/app/act-budgets.test.ts); met in the work, it is no wait.
test("a busy met by the work of an act, like any other problem, stays what it is", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const holder = new Database(join(folder, "db"));
  holder.run("create table one (id integer)");
  holder.run("begin exclusive");
  const other = new Database(join(folder, "db"));
  expect(() => inAct(store, () => other.run("delete from one"))).toThrow(StrayBusy);
  expect(() => inAct(store, () => holder.run("delete from two"))).toThrow("no such table");
  holder.close();
  other.close();
  rmSync(folder, { recursive: true });
});

describe("history", () => {
  test("keeps what a job lived, in one insert", () => {
    inAct(store, () => store.history.remember(remembered({ outcome: "failed" }), 1000));
    expect(inAct(store, () => store.history.finishedIn(EVER))).toEqual([
      {
        class: "tests",
        lane: "small",
        outcome: "failed",
        waited: awakeSpan(5),
        ran: awakeSpan(100),
        peak: 0.4,
        estimate: 0.5,
      },
    ]);
    expect(inAct(store, () => store.history.finishedIn(stampedFrom(1001)))).toEqual([]);
  });

  test("keeps the session of each row in a table of its own, and forgets it with the row", () => {
    const file = join(mkdtempSync(join(tmpdir(), "menisk-")), "queue.db");
    const kept = openQueue(file, simulatedProcess());
    inAct(kept, () => kept.history.remember(remembered({ session: 7 }), 1000));
    inAct(kept, () => kept.history.remember(remembered({ session: 8 }), 1000 + 7 * DAY + 1));
    const read = new Database(file, { readonly: true });
    expect(read.query("select session from history_session").all()).toEqual([{ session: 8 }]);
    expect(read.query("select count(*) as n from history").get()).toEqual({ n: 1 });
    read.close();
    kept.close();
    rmSync(join(file, ".."), { recursive: true });
  });

  test("tells what a session ended lately: newest first, as many as asked, what was run only", () => {
    inAct(store, () => store.history.remember(remembered({ class: "a", ran: awakeSpan(1) }), 1000));
    inAct(store, () =>
      store.history.remember(
        remembered({ class: "b", outcome: "kept", ran: null, peak: null }),
        2000,
      ),
    );
    inAct(store, () =>
      store.history.remember(
        remembered({ class: "c", outcome: "failed", ran: awakeSpan(3) }),
        3000,
      ),
    );
    inAct(store, () =>
      store.history.remember(remembered({ class: "d", session: 8, ran: awakeSpan(4) }), 4000),
    );
    inAct(store, () => store.history.remember(remembered({ class: "e", ran: awakeSpan(5) }), 5000));
    const steps = inAct(store, () => store.history.finishedSteps(EVER, 2));
    expect(steps.get(100)?.map((one) => one.class)).toEqual(["e", "c"]);
    expect(steps.get(8)).toEqual([{ class: "d", outcome: "passed", ran: awakeSpan(4), at: 4000 }]);
    expect(
      inAct(store, () => store.history.finishedSteps(stampedFrom(3000), 9))
        .get(100)
        ?.map((one) => one.class),
    ).toEqual(["e", "c"]);
  });

  test("counts a step by its end, on either side of the edge of the window", () => {
    const EDGE = 5000;
    const rows = [
      { class: "old", session: 7, at: EDGE - 2 },
      { class: "before", session: 100, at: EDGE - 1 },
      { class: "at", session: 100, at: EDGE },
      { class: "after", session: 100, at: EDGE + 1 },
    ];
    for (const { at, ...row } of rows)
      inAct(store, () => store.history.remember(remembered(row), at));
    const steps = inAct(store, () => store.history.finishedSteps(stampedFrom(EDGE), 9));
    expect([...steps.keys()]).toEqual([100]);
    expect(steps.get(100)?.map((one) => one.class)).toEqual(["after", "at"]);
    expect(inAct(store, () => store.history.finishedSteps(stampedFrom(EDGE + 2), 9)).size).toBe(0);
  });

  test("reads the steps of a window without walking the history", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const made = openQueue(file, simulatedProcess());
    inAct(made, () => made.history.remember(remembered(), 1000));
    made.close();
    const reader = openReading(file, simulatedProcess(), "try again");
    const readIn = (window: Window) =>
      inReadAct(reader, () => {
        const asked: string[] = [];
        const restore = onEachQuery((_, sql) => asked.push(sql));
        try {
          return { steps: reader.history.finishedSteps(window, 9), asked };
        } finally {
          restore();
        }
      });
    const { steps, asked } = readIn(EVER);
    const empty = [readIn(stampedFrom(1001)), readIn({ since: 0, until: 999 })];
    reader.close();
    expect(steps.size).toBe(1);
    const planner = new Database(file, { readonly: true });
    const reads = asked.flatMap((sql) =>
      planner
        .query<{ detail: string }, []>(`explain query plan ${sql}`)
        .all()
        .map((line) => line.detail)
        .filter((detail) => /^(SCAN|SEARCH) /.test(detail) && !SCHEMA_READ.test(detail)),
    );
    planner.close();
    rmSync(folder, { recursive: true });
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.filter((detail) => !BOUNDED_SEARCH.test(detail))).toEqual([]);
    // A window with no row, all before it or all dated ahead of it, lists no session: the list would be every
    // session that ever ran.
    for (const none of empty) {
      expect(none.steps.size).toBe(0);
      expect(none.asked.filter((sql) => sql.includes("history_session"))).toEqual([]);
    }
  });

  test("removes what is no longer recent by two searches of the index of the time", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const made = openQueue(file, simulatedProcess());
    const asked: string[] = [];
    const restore = onEachQuery((_, sql) => asked.push(sql));
    try {
      inAct(made, () => made.history.remember(remembered(), 1000));
    } finally {
      restore();
    }
    made.close();
    const planner = new Database(file, { readonly: true });
    const removal = asked.filter((sql) => sql.startsWith("delete from history where"));
    const reads = removal.flatMap((sql) =>
      planner
        .query<{ detail: string }, []>(`explain query plan ${sql}`)
        .all()
        .map((line) => line.detail)
        .filter((detail) => /^(SCAN|SEARCH) /.test(detail)),
    );
    planner.close();
    rmSync(folder, { recursive: true });
    expect(removal).toHaveLength(1);
    expect(reads).toContain("SEARCH history USING COVERING INDEX history_at (at<?)");
    expect(reads).toContain("SEARCH history USING COVERING INDEX history_at (at>?)");
    expect(reads.filter((detail) => /^SCAN history\b/.test(detail))).toEqual([]);
  });

  test("a queue where no job ever ended has no steps, and a reader makes no table to say so", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const made = openQueue(file, simulatedProcess());
    inAct(made, () => storedJobs(made));
    made.close();
    const tables = () =>
      new Database(file, { readonly: true })
        .query<{ name: string }, []>("select name from sqlite_master where type = 'table'")
        .all()
        .map((one) => one.name);
    expect(tables()).not.toContain("history_session");
    expect(tables()).not.toContain("history_strain");
    expect(tables()).not.toContain("history_start");
    const reader = openReading(file, simulatedProcess(), "try again");
    expect(inReadAct(reader, () => reader.history.finishedSteps(EVER, 9)).size).toBe(0);
    reader.close();
    expect(tables()).not.toContain("history_session");
    expect(tables()).not.toContain("history_strain");
    rmSync(folder, { recursive: true });
  });

  describe("the tables beside history", () => {
    const WARNED = { above: 90_000, pressureAtPeak: "warning" } as const;
    const onDisk = () => {
      const file = join(mkdtempSync(join(tmpdir(), "menisk-")), "queue.db");
      return { file, kept: openQueue(file, simulatedProcess()) };
    };
    const rows = (file: string, query: string) => {
      const read = new Database(file, { readonly: true });
      const found = read.query(query).all();
      read.close();
      return found;
    };

    test("keeps what the memory of a run did, for each run, with the pressure unknown as none", () => {
      const { file, kept } = onDisk();
      inAct(kept, () => kept.history.remember(remembered({ strain: WARNED }), 1000));
      inAct(kept, () =>
        kept.history.remember(
          remembered({ strain: { above: 0, pressureAtPeak: undefined } }),
          1001,
        ),
      );
      expect(rows(file, "select id, above, pressure from history_strain order by id")).toEqual([
        { id: 1, above: 90_000, pressure: "warning" },
        { id: 2, above: 0, pressure: null },
      ]);
      kept.close();
    });

    test("keeps the strain of a run counted on the local clock, which reads fractions of a millisecond", () => {
      const { file, kept } = onDisk();
      const watch = memoryWatch({ ceiling: () => 8, pressure: () => "warning" });
      const unread = (ms: number) => ({ ...readingAt(0), awake: null, local: ORIGIN.local + ms });
      watch.sample({ gb: 9, complete: true }, () => unread(0.25));
      watch.sample({ gb: 9, complete: true }, () => unread(61_234.75));
      inAct(kept, () => kept.history.remember(remembered({ strain: watch.strain() }), 1000));
      expect(rows(file, "select above from history_strain")).toEqual([{ above: 61_235 }]);
      expect(rows(file, "select count(*) as n from history")).toEqual([{ n: 1 }]);
      kept.close();
    });

    test("looks the sessions up by an index that keeps the name and the columns it always had", () => {
      const { file, kept } = onDisk();
      inAct(kept, () => kept.history.remember(remembered(), 1000));
      expect(
        rows(
          file,
          "select name from sqlite_master where type = 'index' and name like 'history_session%'",
        ),
      ).toEqual([{ name: "history_session_session" }]);
      expect(
        rows(file, "select name from pragma_index_info('history_session_session') order by seqno"),
      ).toEqual([{ name: "session" }, { name: "id" }]);
      kept.close();
    });

    test("keeps the pressure a run started under, and none for a command that did not run", () => {
      const { file, kept } = onDisk();
      inAct(kept, () => kept.history.remember(remembered({ pressureAtStart: "warning" }), 1000));
      inAct(kept, () =>
        kept.history.remember(remembered({ outcome: "kept", ran: null, peak: null }), 1001),
      );
      expect(rows(file, "select id, pressure from history_start")).toEqual([
        { id: 1, pressure: "warning" },
      ]);
      kept.close();
    });

    test("keeps the processor time of a run where it is known, and no row, never 0, where it is not", () => {
      const { file, kept } = onDisk();
      inAct(kept, () => kept.history.remember(remembered({ processor: 4200 }), 1000));
      inAct(kept, () => kept.history.remember(remembered({ processor: null }), 1001));
      inAct(kept, () => kept.history.remember(remembered({ processor: 0 }), 1002));
      expect(rows(file, "select id, used from history_processor order by id")).toEqual([
        { id: 1, used: 4200 },
        { id: 3, used: 0 },
      ]);
      kept.close();
    });

    test("keeps nothing for a command that did not run", () => {
      const { file, kept } = onDisk();
      inAct(kept, () =>
        kept.history.remember(
          remembered({ outcome: "kept", ran: null, peak: null, strain: null }),
          1000,
        ),
      );
      expect(rows(file, "select count(*) as n from history_strain")).toEqual([{ n: 0 }]);
      expect(rows(file, "select count(*) as n from history_session")).toEqual([{ n: 1 }]);
      kept.close();
    });

    test("forgets each table's rows with the history row they belong to", () => {
      const { file, kept } = onDisk();
      inAct(kept, () => kept.history.remember(remembered({ strain: WARNED }), 1000));
      inAct(kept, () => kept.history.remember(remembered({ strain: WARNED }), 1000 + 7 * DAY + 1));
      expect(rows(file, "select id from history_strain")).toEqual([{ id: 2 }]);
      expect(rows(file, "select id from history_session")).toEqual([{ id: 2 }]);
      kept.close();
    });

    /** A row of each table that no history row owns: only an entry that is in the list is pruned by `remember`. */
    const ORPHAN: Record<string, string> = {
      history_session: "insert into history_session (id, session) values (0, 1)",
      history_strain: "insert into history_strain (id, above, pressure) values (0, 1, null)",
      history_start: "insert into history_start (id, pressure) values (0, 'normal')",
      history_processor: "insert into history_processor (id, used) values (0, 1)",
    };

    test("runs the prune of every entry of the list inside a write", () => {
      const { file, kept } = onDisk();
      inAct(kept, () => kept.history.remember(remembered(), 1000));
      const raw = new Database(file);
      for (const { table } of ANNEX_TABLES) {
        const orphan = ORPHAN[table];
        if (orphan === undefined) throw new Error(`${table} has no orphan in this test`);
        raw.run(orphan);
      }
      raw.close();
      inAct(kept, () => kept.history.remember(remembered(), 1001));
      for (const { table } of ANNEX_TABLES)
        expect(rows(file, `select id from ${table} where id = 0`)).toEqual([]);
      kept.close();
    });

    test("is the list of every history_ table that a write makes, and none has an insert written by hand", () => {
      const { file, kept } = onDisk();
      inAct(kept, () => kept.history.remember(remembered({ strain: WARNED }), 1000));
      const made = rows(
        file,
        "select name from sqlite_master where type = 'table' and name like 'history\\_%' escape '\\' order by name",
      );
      expect(made).toEqual(
        ANNEX_TABLES.map(({ table }) => ({ name: table })).sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      );
      const parts = join(import.meta.dir, "..", "..", "src", "adapters", "queue");
      for (const name of readdirSync(parts)) {
        const source = readFileSync(join(parts, name), "utf8");
        expect(source).not.toMatch(/insert into history_/);
      }
      kept.close();
    });
  });

  test("forgets what is older than a week, and only that", () => {
    inAct(store, () => store.history.remember(remembered({ class: "old" }), 1000));
    inAct(store, () => store.history.remember(remembered({ class: "week" }), 1000 + 7 * DAY - 1));
    inAct(store, () => store.history.remember(remembered({ class: "now" }), 1000 + 7 * DAY + 1));
    expect(inAct(store, () => store.history.finishedIn(EVER).map((one) => one.class))).toEqual([
      "week",
      "now",
    ]);
  });

  test("a command usually runs as long as the median of its last 10 passes", () => {
    const kept = () => {
      inAct(store, () =>
        store.history.remember(remembered({ outcome: "kept", ran: null, peak: null }), 1),
      );
      return inAct(store, () => store.history.finishedIn(EVER)).at(-1)?.ran;
    };
    expect(kept()).toBeNull();
    for (const ran of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 1000])
      inAct(store, () => store.history.remember(remembered({ ran: awakeSpan(ran) }), 1));
    inAct(store, () =>
      store.history.remember(remembered({ outcome: "failed", ran: awakeSpan(99_999) }), 1),
    );
    inAct(store, () =>
      store.history.remember(remembered({ task: taskNamed("other"), ran: awakeSpan(99_999) }), 1),
    );
    expect(kept()).toEqual(awakeSpan(6));
  });

  test("the usual run of a command is the median on each clock on its own: an unread awake time hides no calendar one", () => {
    for (const ran of [spanOf(1000, 10), spanOf(2000, null), spanOf(3000, 30)])
      inAct(store, () => store.history.remember(remembered({ ran }), 1));
    inAct(store, () =>
      store.history.remember(remembered({ outcome: "kept", ran: null, peak: null }), 1),
    );
    expect(inAct(store, () => store.history.finishedIn(EVER)).at(-1)?.ran).toEqual(
      spanOf(2000, 10),
    );
  });

  test("the usual run of a command whose passes read no awake time has none, and still has its calendar time", () => {
    for (const ran of [spanOf(1000, null), spanOf(3000, null)])
      inAct(store, () => store.history.remember(remembered({ ran }), 1));
    inAct(store, () =>
      store.history.remember(remembered({ outcome: "kept", ran: null, peak: null }), 1),
    );
    expect(inAct(store, () => store.history.finishedIn(EVER)).at(-1)?.ran).toEqual(
      spanOf(1000, null),
    );
  });

  test("a machine that cannot read the awake clock writes no awake time, and a reader that can reads the calendar's", () => {
    inAct(store, () =>
      store.history.remember(
        remembered({ waited: spanOf(5000, null), ran: spanOf(9000, null) }),
        1000,
      ),
    );
    expect(inAct(store, () => store.history.finishedIn(EVER))).toMatchObject([
      { waited: spanOf(5000, null), ran: spanOf(9000, null) },
    ]);
    expect(inAct(store, () => store.history.finishedSteps(EVER, 5).get(100))).toEqual([
      { class: "tests", outcome: "passed", ran: spanOf(9000, null), at: 1000 },
    ]);
  });

  test("does not touch the runs that estimate a job", () => {
    inAct(store, () =>
      store.runs.saveRun(taskNamed("run tests here"), { peak: 1, showsNeed: true }),
    );
    inAct(store, () => store.history.remember(remembered(), 1));
    expect(inAct(store, () => store.runs.past(taskNamed("run tests here").text)).own).toEqual([
      { peak: 1, showsNeed: true },
    ]);
  });
});

describe("the container of a job", () => {
  const held = (id = 7) => ({
    container: { kind: "session" as const, id, born: "then" },
    wrapper: { pid: 1, born: "then" },
    command: { pid: id, born: "then" },
    startedAt: readingAt(20).wall,
  });

  test("is not said to be none of a file that holds no queue", () => {
    filed((_, path) => expect(() => containerRows(`${path}.absent`)).toThrow("there is no queue"));
  });

  test("is kept with the job, and ends with it", () => {
    filed((file, path) => {
      const id = inAct(file, () => file.jobs.add(job()));
      inAct(file, () => file.jobs.start(id, 1, readingAt(20)));
      inAct(file, () => file.jobs.holdContainer(held()));
      expect(inAct(file, () => storedJobs(file))[0]?.container).toEqual({
        kind: "session",
        id: 7,
        born: "then",
      });
      expect(containerRows(path)).toHaveLength(1);
      inAct(file, () => file.jobs.remove(id));
      expect(containerRows(path)).toEqual([]);
    });
  });

  test("is told again when it is held again, not twice", () => {
    filed((file, path) => {
      inAct(file, () => file.jobs.add(job()));
      inAct(file, () => file.jobs.holdContainer(held(7)));
      inAct(file, () => file.jobs.holdContainer(held(8)));
      expect(containerRows(path).map((one) => one.value)).toEqual(["8:then"]);
    });
  });

  test("of a kind this menisk does not know is none, as a job without one", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-kind-"));
    const file = join(folder, "queue.db");
    const own = openQueue(file, simulatedProcess());
    const id = inAct(own, () => own.jobs.add(job()));
    new Database(file).run(
      `insert into job_container values (${id}, 'job-object', 'handle', 1, 'then', 2, 'then', 20)`,
    );
    expect(inAct(own, () => storedJobs(own))[0]?.container).toBeNull();
    own.close();
    rmSync(folder, { recursive: true });
  });

  test("a row whose job is gone is forgotten and no other", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-orphan-"));
    const file = join(folder, "queue.db");
    const own = openQueue(file, simulatedProcess());
    const kept = inAct(own, () => own.jobs.add(job()));
    const gone = inAct(own, () => own.jobs.add(job({ pid: 2 })));
    inAct(own, () => own.jobs.holdContainer(held(1)));
    inAct(own, () => own.jobs.holdContainer({ ...held(2), wrapper: job({ pid: 2 }) }));
    // An older menisk takes the row of the job and knows nothing of the rows beside it.
    const older = new Database(file);
    older.run(`delete from job where id = ${gone}`);
    older.close();
    inAct(own, () => own.jobs.forgetOrphanContainers());
    expect(containerRows(file).map((one) => one.jobId)).toEqual([kept]);
    own.close();
    rmSync(folder, { recursive: true });
  });
});

describe("a store that only reads", () => {
  test("reads what another wrote, and changes nothing in the file", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const writer = openQueue(file, simulatedProcess());
    const id = inAct(writer, () => writer.jobs.add(job()));
    inAct(writer, () => writer.jobs.start(id, 3, readingAt(20)));
    inAct(writer, () =>
      writer.history.remember(
        {
          task: taskNamed("run tests here"),
          session: 100,
          class: "tests",
          lane: "small",
          outcome: "passed",
          waited: awakeSpan(1),
          ran: awakeSpan(9),
          peak: 0.4,
          estimate: 0.5,
          strain: null,
          peakedAwake: null,
          pressureAtStart: null,
          processor: null,
        },
        1000,
      ),
    );
    writer.close();
    const before = readFileSync(file);
    const reader = openReading(file, simulatedProcess(), "try again");
    expect(inReadAct(reader, () => reader.jobs.running())).toMatchObject([{ id, cost: 3 }]);
    expect(inReadAct(reader, () => reader.history.finishedSteps(EVER, 5).get(100))).toHaveLength(1);
    reader.close();
    expect(readFileSync(file).equals(before)).toBe(true);
    // The check can see a change: a writer's job changes the same bytes.
    const again = openQueue(file, simulatedProcess());
    inAct(again, () => again.jobs.add(job()));
    again.close();
    expect(readFileSync(file).equals(before)).toBe(false);
    rmSync(folder, { recursive: true });
  });

  test("no queue file is an empty queue: nothing is made, and the queue is picked up when it appears", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const reader = openReading(file, simulatedProcess(), "try again");
    expect(inReadAct(reader, () => reader.jobs.running())).toEqual([]);
    expect(inReadAct(reader, () => reader.jobs.waiting())).toEqual([]);
    expect(inReadAct(reader, () => reader.history.finishedSteps(EVER, 5)).size).toBe(0);
    expect(existsSync(file)).toBe(false);
    const writer = openQueue(file, simulatedProcess());
    const id = inAct(writer, () => writer.jobs.add(job()));
    writer.close();
    expect(inReadAct(reader, () => reader.jobs.waiting()).map((one) => one.id)).toEqual([id]);
    reader.close();
    rmSync(folder, { recursive: true });
  });

  test("a store that does not create is an empty queue where none lies: what it writes is lost, and nothing is made", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const unmade = openQueue(file, simulatedProcess(), { create: false });
    inAct(unmade, () => undefined);
    inAct(unmade, () => unmade.updates.saveUpdateCheck(1, "9.9.9"));
    expect(inAct(unmade, () => unmade.updates.updateCheck())).toEqual({
      askedAt: 1,
      latest: "9.9.9",
    });
    expect(existsSync(file)).toBe(false);
    unmade.close();
    rmSync(folder, { recursive: true });
  });

  test("a store that stood in for no queue reads the queue a run makes meanwhile, and does not call it lost", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const unmade = openQueue(file, simulatedProcess(), { create: false });
    inAct(unmade, () => undefined);
    const writer = openQueue(file, simulatedProcess());
    const id = inAct(writer, () => writer.jobs.add(job()));
    writer.close();
    expect(inAct(unmade, () => storedJobs(unmade)).map((one) => one.id)).toEqual([id]);
    unmade.close();
    rmSync(folder, { recursive: true });
  });

  test("a store that opened a file still says it is lost when that file is deleted", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const made = openQueue(file, simulatedProcess());
    inAct(made, () => undefined);
    made.close();
    const opened = openQueue(file, simulatedProcess(), { create: false });
    inAct(opened, () => undefined);
    rmSync(file);
    expect(() => inAct(opened, () => storedJobs(opened))).toThrow(NoAnswer);
    opened.close();
    rmSync(folder, { recursive: true });
  });

  test("a store that does not create brings a queue that is there to the current schema, once", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const old = new Database(file, { strict: true });
    old.run(SCHEMA_V1);
    old.close();
    const upgraded = openQueue(file, simulatedProcess(), { create: false });
    inAct(upgraded, () => undefined);
    upgraded.close();
    const db = new Database(file, { readonly: true });
    expect(
      db.query("select name from sqlite_master where name = 'job_container'").all(),
    ).toHaveLength(1);
    db.close();
    rmSync(folder, { recursive: true });
  });

  test("a queue deleted while it is read is an empty one, and read again once it is made", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const writer = openQueue(file, simulatedProcess());
    inAct(writer, () => writer.jobs.add(job()));
    writer.close();
    const reader = openReading(file, simulatedProcess(), "try again");
    expect(inReadAct(reader, () => reader.jobs.waiting())).toHaveLength(1);
    rmSync(file);
    expect(inReadAct(reader, () => reader.jobs.waiting())).toEqual([]);
    expect(existsSync(file)).toBe(false);
    const made = openQueue(file, simulatedProcess());
    inAct(made, () => made.jobs.add(job()));
    made.close();
    expect(inReadAct(reader, () => reader.jobs.waiting())).toHaveLength(1);
    reader.close();
    rmSync(folder, { recursive: true });
  });

  test("a file with no schema yet is an empty queue, read again once the schema is made", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    writeFileSync(file, "");
    const reader = openReading(file, simulatedProcess(), "try again");
    expect(inReadAct(reader, () => reader.jobs.waiting())).toEqual([]);
    const writer = openQueue(file, simulatedProcess());
    const id = inAct(writer, () => writer.jobs.add(job()));
    writer.close();
    expect(inReadAct(reader, () => reader.jobs.waiting()).map((one) => one.id)).toEqual([id]);
    reader.close();
    rmSync(folder, { recursive: true });
  });

  test("a queue deleted during a reading is read once: a reader that is told asks again at its next reading", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const file = join(folder, "queue.db");
    const writer = openQueue(file, simulatedProcess());
    inAct(writer, () => writer.jobs.add(job()));
    writer.close();
    const reader = openReading(file, simulatedProcess(), "try again");
    let reads = 0;
    const deleting = () => {
      reads++;
      rmSync(file, { force: true });
      return reader.jobs.waiting();
    };
    // Where the system tells a reader at once the reading is no answer, where it does not the reading is whole.
    try {
      expect(inReadAct(reader, deleting)).toHaveLength(1);
    } catch (error) {
      expect(error).toBeInstanceOf(NoAnswer);
    }
    expect(reads).toBe(1);
    expect(inReadAct(reader, () => reader.jobs.waiting())).toEqual([]);
    reader.close();
    rmSync(folder, { recursive: true });
  });
});

describe("a queue that a program died in the middle of writing", () => {
  let folder: string;
  let file: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "menisk-"));
    file = join(folder, "queue.db");
  });
  afterEach(() => rmSync(folder, { recursive: true }));

  const journal = () => `${file}-journal`;

  const runColumns = () => {
    const db = new Database(file, { readonly: true });
    const names = db.query<{ name: string }, []>("pragma table_info(run)").all();
    db.close();
    return names.map(({ name }) => name);
  };

  test("a reading of it rolls the journal back and reads, and makes no table", () => {
    leaveHotJournal(file);
    const reader = openReading(file, simulatedProcess(), "try again");
    expect(inReadAct(reader, () => reader.runs.past(taskNamed("tests").text))).toEqual(NOTHING);
    reader.close();
    expect(existsSync(journal())).toBe(false);
    // Only the journal is rolled back: an older queue is not brought up to date by a reader.
    expect(runColumns()).not.toContain("shape");
  });

  test("the hook reads it the same way", () => {
    leaveHotJournal(file);
    expect(runsOf(file, taskNamed("tests").text)).toEqual(NOTHING);
    expect(existsSync(journal())).toBe(false);
    expect(runColumns()).not.toContain("shape");
  });
});

describe("a stop that waits on the awake clock", () => {
  const GRACE = 10;
  const id = () => inAct(store, () => store.jobs.add(job()));
  /** A reading of the three clocks, far apart on purpose. */
  const at = (wallMs: number, awake: number | null) => ({
    wall: ORIGIN.wall + wallMs,
    awake,
    local: 0,
  });
  const AWAKE = ORIGIN.awake;

  /** The stop of a job as a sweep that asked at `ms` wrote it. */
  const askedAt = (file: StoredQueue, ms: number, awake: number | null) =>
    inAct(file, () =>
      file.jobs.keepStop(job(), { asked: at(ms, awake), killDue: null, found: [] }),
    );
  const dueAt = (file: StoredQueue, stopping: number, ms: number, awake: number | null) =>
    stepDue(
      inAct(file, () => file.jobs.stops().get(stopping)),
      at(ms, awake),
      GRACE,
    );

  test("a sleep of the machine between TERM and KILL gives the command no extra time, nor takes it", () => {
    const stopping = id();
    askedAt(store, 1_000, AWAKE);
    // The calendar says an hour passed, the machine ran 5 ms.
    expect(dueAt(store, stopping, 3_601_000, AWAKE + 5)).toBeUndefined();
    expect(dueAt(store, stopping, 3_601_010, AWAKE + 10)).toBe("kill");
  });

  test("a TERM that an older menisk gave, with no awake stamp, keeps the grace of the calendar", () => {
    filed((file, path) => {
      const stopping = inAct(file, () => file.jobs.add(job()));
      askedAt(file, 1_000, AWAKE);
      const db = new Database(path);
      db.run("update job_stop set term_awake = null");
      db.close();
      expect(dueAt(file, stopping, 1_001, AWAKE + 1_000_000)).toBeUndefined();
      expect(dueAt(file, stopping, 1_010, AWAKE + 1_000_000)).toBe("kill");
    });
  });

  test("a menisk that cannot read the awake clock stamps nothing as awake and reads the calendar", () => {
    filed((file, path) => {
      const stopping = inAct(file, () => file.jobs.add(job()));
      askedAt(file, 1_000, null);
      const db = new Database(path);
      expect(db.query("select term_at, term_awake from job_stop").get()).toEqual({
        term_at: ORIGIN.wall + 1_000,
        term_awake: null,
      });
      db.close();
      expect(dueAt(file, stopping, 1_009, AWAKE)).toBeUndefined();
      expect(dueAt(file, stopping, 1_010, AWAKE)).toBe("kill");
    });
  });

  test("one record holds what every maker of a stop wrote: the first ask and force, and all that was found", () => {
    const [one, two] = [1, 2].map((pid) => ({ pid, born: `boot:${pid}` }));
    if (!one || !two) throw new Error("two processes are named above");
    const stopping = id();
    const moment = (ms: number) => ({ wall: ORIGIN.wall + ms, awake: AWAKE + ms });
    inAct(store, () =>
      store.jobs.keepStop(job(), { asked: moment(1), killDue: null, found: [one] }),
    );
    inAct(store, () =>
      store.jobs.keepStop(job(), { asked: moment(2), killDue: moment(3), found: [] }),
    );
    inAct(store, () =>
      store.jobs.keepStop(job(), { asked: moment(4), killDue: moment(5), found: [two, one] }),
    );
    expect(inAct(store, () => store.jobs.stops().get(stopping))).toEqual({
      asked: moment(1),
      killDue: moment(3),
      found: [one, two],
    });
  });

  test("a write that changes nothing is not made", () => {
    filed((file, path) => {
      const one = { pid: 1, born: "boot:1" };
      inAct(file, () => file.jobs.add(job()));
      const reader = new Database(path);
      const version = () => reader.query("pragma data_version").get();
      const written = (forced: boolean, found = [one]) => {
        const before = version();
        const asked = at(1_000, AWAKE);
        inAct(file, () =>
          file.jobs.keepStop(job(), { asked, killDue: forced ? asked : null, found }),
        );
        return Bun.deepEquals(before, version()) ? "nothing" : "written";
      };
      expect([written(false), written(false), written(true), written(true)]).toEqual([
        "written",
        "nothing",
        "written",
        "nothing",
      ]);
      expect(written(false)).toBe("nothing");
      expect(written(false, [{ pid: 2, born: "boot:2" }])).toBe("written");
      reader.close();
    });
  });

  test("the stop of a job is read alone, and leaves with it", () => {
    const [stopping, other] = [job(), job({ pid: 2 })];
    const stopped = inAct(store, () => store.jobs.add(stopping));
    inAct(store, () => store.jobs.add(other));
    const asked = { wall: ORIGIN.wall, awake: AWAKE };
    const stop = { asked, killDue: null, found: [{ pid: 1, born: "boot:1" }] };
    inAct(store, () => store.jobs.keepStop(stopping, stop));
    const read = () =>
      inAct(store, () => [store.jobs.rowStop(stopping), store.jobs.rowStop(other)]);
    expect(read()).toEqual([{ stop }, { stop: undefined }]);
    inAct(store, () => store.jobs.remove(stopped));
    expect(read()).toEqual([undefined, { stop: undefined }]);
    expect(inAct(store, () => store.jobs.stops())).toEqual(new Map());
  });
});

test("a wrapped line with no run of its own takes the memory of the plain command behind it", () => {
  for (let run = 0; run < 3; run++)
    inAct(store, () =>
      store.runs.saveRun(taskFor(["npx", "tsc"], HERE), { peak: 0.4, showsNeed: true }),
    );
  const expected = (...command: string[]) =>
    estimate(
      inAct(store, () => store.runs.past(taskFor(command, HERE).text)),
      { fallback: 4, given: null, unknown: false, ofWrapper: false },
    );
  expect(expected("timeout", "60", "npx", "tsc")).toEqual({ cost: 0.4, from: "alike" });
  expect(expected("env", "NODE_OPTIONS=--fake", "npx", "tsc")).toEqual({
    cost: 4,
    from: "default",
  });
});
