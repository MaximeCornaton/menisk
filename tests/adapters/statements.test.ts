import { Database } from "bun:sqlite";
import { expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { UsageStore } from "../../src/adapters/usage-store.ts";
import { attemptOf, inAct, inUsageAct, simulatedProcess } from "../support.ts";

// Bun's `run` of a script goes on after a statement that fails and says how the last one ended, so a failure in the
// middle of a schema was swallowed and the act committed. Every statement runs on its own.

test("a failing statement in the middle of a schema is thrown, and nothing of the schema stays", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const file = join(folder, "queue.db");
  const connection = simulatedProcess().open(file, {
    noun: "the queue",
    mode: "write",
    create: true,
    schema: {
      create: [
        "create table one (id integer not null)",
        "insert into one (id) values (null)",
        "create table three (id integer)",
      ],
      steps: [],
    },
  });
  expect(() => connection.act(attemptOf(), () => undefined)).toThrow("NOT NULL");
  connection.close();
  const db = new Database(file, { readonly: true });
  expect(db.query("select name from sqlite_master").all()).toEqual([]);
  db.close();
  rmSync(folder, { recursive: true });
});

/** Whether SQLite reads the whole text as one statement: what it prepares of a script stops at the end of its first. */
function isOneStatement(db: Database, sql: string): boolean {
  return db.prepare(sql).toString().trimEnd() === sql.trimEnd();
}

test("no `run` of the stores is given a script", () => {
  const folder = mkdtempSync(join(tmpdir(), "menisk-"));
  const scripts: string[] = [];
  const run = Database.prototype.run;
  const spy = spyOn(Database.prototype, "run").mockImplementation(function (
    this: Database,
    sql,
    ...bindings
  ) {
    if (!isOneStatement(this, sql)) scripts.push(sql);
    return run.call(this, sql, ...bindings);
  });
  try {
    const connections = simulatedProcess();
    const queue = new QueueStore(join(folder, "queue.db"), connections);
    inAct(queue, () => {
      queue.remember(
        {
          task: "task",
          class: "class",
          lane: "small",
          outcome: "passed",
          waited: { wall: 1, awake: 1 },
          ran: { wall: 1, awake: 1 },
          peak: 1,
          estimate: 1,
          session: 1,
          strain: { above: 0, pressureAtPeak: undefined },
        },
        1000,
      );
      queue.saveUpdateCheck(1000, null);
    });
    queue.close();
    const usage = new UsageStore(join(folder, "usage.db"), connections);
    inUsageAct(usage, () => usage.nextRead("a.jsonl"));
    usage.close();
  } finally {
    spy.mockRestore();
    rmSync(folder, { recursive: true });
  }
  expect(scripts).toEqual([]);
});
