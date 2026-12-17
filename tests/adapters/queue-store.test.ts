import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NoAnswer } from "../../src/adapters/no-answer.ts";
import { type NewJob, QueueStore, readRuns } from "../../src/adapters/queue-store.ts";

let store: QueueStore;
beforeEach(() => {
  store = new QueueStore(":memory:");
});
afterEach(() => store.close());

const job = (given: Partial<NewJob> = {}): NewJob => ({
  pid: 1,
  born: "then",
  session: 100,
  class: "tests",
  task: "run tests here",
  line: "run tests",
  folder: "/",
  content: null,
  priority: false,
  defaultCost: 4,
  givenCost: null,
  timeout: 30,
  queuedAt: 10,
  ...given,
});

describe("jobs", () => {
  test("a job waits, runs, then leaves", () => {
    const id = store.add(job({ priority: true }));
    expect(store.waiting()).toEqual([
      { ...job({ priority: true }), id, startedAt: null, command: null },
    ]);
    expect(store.running()).toEqual([]);

    store.start(id, "large", 3, 20);
    expect(store.waiting()).toEqual([]);
    expect(store.running()).toMatchObject([{ id, cost: 3, startedAt: 20, priority: true }]);
    store.holdFor(id, { pid: 2, born: "later" });
    expect(store.running()).toMatchObject([{ id, command: { pid: 2, born: "later" } }]);

    store.remove(id);
    expect(store.jobs()).toEqual([]);
  });

  test("a session is served lane by lane, and stays so when its job has left", () => {
    const first = store.add(job());
    store.start(first, "large", 4, 20);
    store.remove(first);
    expect(store.servedAt("large", 100)).toBe(20);
    expect(store.servedAt("small", 100)).toBeNull();
    expect(store.servedAt("large", 200)).toBeNull();
  });

  test("an id is never given twice, so it tells who came first", () => {
    const first = store.add(job());
    store.remove(first);
    expect(store.add(job())).toBeGreaterThan(first);
  });

  test("a deleted database is left for the new one, where no id comes again", () => {
    const folder = mkdtempSync(join(tmpdir(), "menisk-"));
    const onDisk = new QueueStore(join(folder, "queue.db"));
    const add = () => onDisk.transaction(() => onDisk.add(job()));
    const before = add();
    rmSync(join(folder, "queue.db"));
    expect(add).toThrow(NoAnswer);
    const after = add();
    expect(after).toBeGreaterThan(before);
    expect(onDisk.transaction(() => onDisk.jobs()).map(({ id }) => id)).toEqual([after]);
    onDisk.close();
    rmSync(folder, { recursive: true });
  });
});

test("only the last 10 runs of a task are kept", () => {
  store.saveRun("other", { peak: 99, passed: false });
  for (let peak = 1; peak <= 12; peak++) store.saveRun("tests", { peak, passed: true });
  expect(store.runs("tests").map((run) => run.peak)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  expect(store.runs("other")).toEqual([{ peak: 99, passed: false }]);
});

test("the hook reads the runs of a task without creating the queue nor waiting for it", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const path = join(folder, "queue.db");
  expect(() => readRuns(path, "tests")).toThrow("unable to open database file");
  expect(existsSync(path)).toBe(false);

  const onDisk = new QueueStore(path);
  onDisk.saveRun("tests", { peak: 2, passed: true });
  expect(readRuns(path, "tests")).toEqual([{ peak: 2, passed: true }]);
  const asked = performance.now();
  onDisk.transaction(() => expect(() => readRuns(path, "tests")).toThrow("database is locked"));
  expect(performance.now() - asked).toBeLessThan(1000);
  onDisk.close();
  rmSync(folder, { recursive: true });
});

describe("a pass", () => {
  const HOUR = 3_600_000;

  test("lives one day from the last time it was proven", () => {
    expect(store.hasPassed("content", 0)).toBe(false);
    store.savePass("content", 0);
    expect(store.hasPassed("content", 23 * HOUR)).toBe(true);
    expect(store.hasPassed("content", 24 * HOUR)).toBe(false);
    store.savePass("content", 10 * HOUR);
    expect(store.hasPassed("content", 33 * HOUR)).toBe(true);
  });

  test("is forgotten when asked", () => {
    store.savePass("content", 0);
    store.forgetPass("content");
    expect(store.hasPassed("content", 0)).toBe(false);
  });
});

test("a busy database is no answer; any other problem stays what it is", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const holder = new Database(join(folder, "db"));
  holder.run("create table one (id integer)");
  holder.run("begin exclusive");
  const other = new Database(join(folder, "db"));
  expect(() => store.transaction(() => other.run("delete from one"))).toThrow(NoAnswer);
  expect(() => store.transaction(() => holder.run("delete from two"))).toThrow("no such table");
  holder.close();
  other.close();
  rmSync(folder, { recursive: true });
});
