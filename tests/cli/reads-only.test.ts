import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { minorsAfterThisOne } from "../support.ts";
import { MAIN, TestMachine } from "./machine.ts";

setDefaultTimeout(60_000);

/**
 * Every way to ask something of Menisk that only reads, and so never makes `~/.menisk/queue.db`: a new command
 * that only reads is added here, and nothing else says what the promise covers. `person` runs it at a terminal,
 * where `status` asks which version is the latest.
 */
const READ_ONLY: Record<string, { args: string[]; person?: true }> = {
  status: { args: ["status"] },
  "status at a terminal": { args: ["status"], person: true },
  "status --json": { args: ["status", "--json"] },
  "status --live without a terminal": { args: ["status", "--live"] },
  history: { args: ["history"] },
  "history --json": { args: ["history", "--json"] },
  explain: { args: ["explain", "--", "true"] },
  tokens: { args: ["tokens"] },
};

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
const queueFile = () => join(machine.home, ".menisk", "queue.db");

for (const [name, { args, person }] of Object.entries(READ_ONLY)) {
  test(`${name} on a machine with no queue makes none, the update check being on`, async () => {
    const env = checkOn();
    const child = person
      ? machine.inTerminalWith(env, ...args)
      : machine.start([MAIN, ...args], { env });
    expect((await machine.result(child)).code).toBe(0);
    expect(existsSync(queueFile())).toBe(false);
  });
}

const FOREIGN_PID = 2_147_483_000;
const OVER_ITS_LIMIT = 70_000;

/** A running job whose `menisk run` is gone and whose limit has passed: the next sweep stops it and frees its place. */
function leaveOneBehind(): number {
  const store = new QueueStore(queueFile());
  const now = Date.now();
  const id = store.add({
    pid: FOREIGN_PID,
    born: "not any process",
    session: 1,
    class: "tests",
    task: "left",
    line: "sleep 99",
    folder: "/",
    content: null,
    priority: false,
    defaultCost: 1,
    givenCost: null,
    timeout: 1,
    queuedAt: now - OVER_ITS_LIMIT,
  });
  store.start(id, 1, now - OVER_ITS_LIMIT);
  store.close();
  return id;
}

const jobIds = () => machine.rows<{ id: number }>("select id from job").map(({ id }) => id);

test("a command that only reads leaves a job left behind where it is: the sweep of a run frees it", async () => {
  const id = leaveOneBehind();
  for (const { args } of Object.values(READ_ONLY)) {
    await machine.result(machine.start([MAIN, ...args], { env: checkOn() }));
    expect(jobIds()).toEqual([id]);
  }
  expect((await machine.result(machine.menisk("run", "--", "true"))).code).toBe(0);
  expect(jobIds()).toEqual([]);
});

const tables = () =>
  machine
    .rows<{ name: string }>("select name from sqlite_master where type = 'table'")
    .map(({ name }) => name);

test("a queue that has run nothing yet is no history, and a command that only reads makes no table in it", async () => {
  const store = new QueueStore(queueFile());
  store.transaction(() => store.jobs());
  store.close();
  const before = tables();
  expect(before).not.toContain("history");
  for (const { args } of Object.values(READ_ONLY)) {
    expect((await machine.result(machine.start([MAIN, ...args], { env: checkOn() }))).code).toBe(0);
    expect(tables()).toEqual(before);
  }
});
