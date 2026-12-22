import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { SCHEMA_V1 } from "../adapters/queue-store-v1.ts";
import { minorsAfterThisOne } from "../support.ts";
import { HAS_TERMINAL_TOOL, TestMachine } from "./machine.ts";
import { writeOldQueue } from "./old-queue.ts";
import { ask, READERS } from "./readers.ts";

setDefaultTimeout(60_000);

let machine: TestMachine;
let release: string;
beforeEach(() => {
  machine = new TestMachine();
  release = join(machine.home, "release");
  mkdirSync(release);
  writeFileSync(join(release, "VERSION"), `${minorsAfterThisOne(1)}\n`);
});
afterEach(() => machine.stop());

/** The update check is on, and asks a folder of the machine, never the network. */
const checkOn = () => ({ MENISK_NO_UPDATE_CHECK: "", MENISK_BASE_URL: `file://${release}` });
const folder = () => join(machine.home, ".menisk");
const queueFile = () => join(folder(), "queue.db");

/** The queue and what lies beside it (its journal), with what each holds: nothing is added, removed or changed. */
const snapshot = () =>
  Object.fromEntries(
    readdirSync(folder())
      .filter((name) => name.startsWith("queue.db"))
      .map((name) => [name, readFileSync(join(folder(), name))]),
  );

/** `status` is the one reader that writes into a queue that is there: it tidies it and keeps the memo of the update check. */
const writesQueue = (way: (typeof READERS)[string]) => way.args[0] === "status";

const tables = () =>
  machine
    .rows<{ name: string }>("select name from sqlite_master where type = 'table'")
    .map(({ name }) => name);

describe("a queue of the oldest schema a current program opens", () => {
  for (const [name, way] of Object.entries(READERS)) {
    if (writesQueue(way)) continue;
    test.skipIf(way.person === true && !HAS_TERMINAL_TOOL)(
      `${name} reads it, says nothing of its schema and leaves every byte of it`,
      async () => {
        writeOldQueue(machine);
        const before = snapshot();
        expect((await machine.result(ask(machine, way, checkOn()))).code).toBe(0);
        expect(snapshot()).toEqual(before);
      },
    );
  }

  test("status brings it to the current schema, and keeps what it held", async () => {
    writeOldQueue(machine);
    expect(tables()).not.toContain("job_container");
    expect((await machine.result(machine.menisk("status"))).code).toBe(0);
    expect(tables()).toContain("job_container");
    expect(machine.rows("select task from history")).toEqual([{ task: "task" }]);
  });
});

describe("a queue that is there and has run nothing yet", () => {
  test("no command that never makes the queue makes a table in it", async () => {
    mkdirSync(folder(), { recursive: true });
    const store = new QueueStore(queueFile());
    store.transaction(() => store.jobs());
    store.close();
    const before = tables();
    expect(before).not.toContain("history");
    for (const way of Object.values(READERS)) {
      if (writesQueue(way) || (way.person === true && !HAS_TERMINAL_TOOL)) continue;
      expect((await machine.result(ask(machine, way, checkOn()))).code).toBe(0);
      expect(tables()).toEqual(before);
    }
  });
});

/** Rows enough that a transaction with a tiny cache writes pages into the file before it ends. */
const SPILLED_ROWS = 20_000;

/**
 * What a program that died in a write leaves: the queue with pages of a transaction in it, and its journal, which
 * holds the pages as they were. Made by copying both while that transaction is open, so that no lock holds them.
 */
function writeHotJournal(): void {
  const origin = join(machine.home, "origin.db");
  const db = new Database(origin, { strict: true });
  db.run(SCHEMA_V1);
  db.run("pragma cache_spill = 1; pragma cache_size = -4");
  db.run("begin");
  for (let row = 0; row < SPILLED_ROWS; row++)
    db.run("insert into pass (content, at) values (?, ?)", [`pass ${row}`, row]);
  mkdirSync(folder(), { recursive: true });
  cpSync(origin, queueFile());
  cpSync(`${origin}-journal`, `${queueFile()}-journal`);
  db.run("rollback");
  db.close();
}

const HALFWAY = "menisk: a write to the queue stopped halfway: the next `menisk run` repairs it\n";

describe("a queue that a program died in the middle of writing", () => {
  const asked = (name: string) => {
    const way = READERS[name];
    if (!way) throw new Error(`no way to ask ${name}`);
    return machine.result(ask(machine, way, checkOn()));
  };

  test.each(["history", "explain"])(
    "%s says so in one line, with no stack, and writes nothing",
    async (name) => {
      writeHotJournal();
      const before = snapshot();
      expect(await asked(name)).toEqual({ output: "", errors: HALFWAY, code: 2 });
      expect(snapshot()).toEqual(before);
    },
  );

  test("the hook says so in one line, as it does for a queue that is busy, and writes nothing", async () => {
    writeHotJournal();
    const before = snapshot();
    expect(await asked("hook")).toEqual({ output: "", errors: HALFWAY, code: 1 });
    expect(snapshot()).toEqual(before);
  });

  test("the next writer repairs it", async () => {
    writeHotJournal();
    expect((await machine.result(machine.menisk("run", "--", "true"))).code).toBe(0);
    expect((await asked("history")).code).toBe(0);
    expect(readdirSync(folder())).not.toContain("queue.db-journal");
  });
});
