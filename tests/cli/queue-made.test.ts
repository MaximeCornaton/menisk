import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { parseJson } from "../../src/domain/json.ts";
import { holdRead, refusesReaders } from "../adapters/holder.ts";
import { leaveHotJournal } from "../adapters/hot-journal.ts";
import { inAct, jsonAt, simulatedProcess, storedJobs } from "../support.ts";
import { until } from "../until.ts";
import { HAS_TERMINAL_TOOL, TestMachine } from "./machine.ts";
import { writeOldQueue } from "./old-queue.ts";
import { ask, READERS, updateCheckOn } from "./readers.ts";

let machine: TestMachine;
let checkOn: Record<string, string>;
beforeEach(() => {
  machine = new TestMachine();
  checkOn = updateCheckOn(machine);
});
afterEach(() => machine.stop());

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
        expect((await machine.result(ask(machine, way, checkOn))).code).toBe(0);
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
    const store = new QueueStore(queueFile(), simulatedProcess());
    inAct(store, () => storedJobs(store));
    store.close();
    const before = tables();
    expect(before).not.toContain("history");
    for (const way of Object.values(READERS)) {
      if (writesQueue(way) || (way.person === true && !HAS_TERMINAL_TOOL)) continue;
      expect((await machine.result(ask(machine, way, checkOn))).code).toBe(0);
      expect(tables()).toEqual(before);
    }
  });
});

/** What a program that died in a write leaves in the queue of the machine. */
function writeHotJournal(): void {
  mkdirSync(folder(), { recursive: true });
  leaveHotJournal(queueFile());
}

describe("a queue that a program died in the middle of writing", () => {
  const asked = (name: string) => {
    const way = READERS[name];
    if (!way) throw new Error(`no way to ask ${name}`);
    return machine.result(ask(machine, way, checkOn));
  };

  test.each(["history", "explain", "hook"])(
    "%s repairs it, as a writer does, and answers as if nothing had happened",
    async (name) => {
      writeHotJournal();
      const { errors, code } = await asked(name);
      expect({ errors, code }).toEqual({ errors: "", code: 0 });
      expect(readdirSync(folder())).not.toContain("queue.db-journal");
      expect(machine.rows("select content from pass")).toEqual([]);
    },
  );
});

describe("status while another process reads the queue", () => {
  test("waits for it, then prints the queue on its output", async () => {
    mkdirSync(folder(), { recursive: true });
    const store = new QueueStore(queueFile(), simulatedProcess());
    inAct(store, () => storedJobs(store));
    store.close();
    const reader = await holdRead(queueFile());
    const status = machine.menisk("status", "--json");
    try {
      // Its one exclusive act waits for the reader: only then does the reader let go.
      await until(() => refusesReaders(queueFile()));
    } finally {
      await reader.release();
    }
    const { output, code } = await machine.result(status);
    expect({ code, pressure: jsonAt(parseJson(output), "pressure") }).toEqual({
      code: 0,
      pressure: expect.any(String),
    });
  });
});
