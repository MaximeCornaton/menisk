import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { homeEnv } from "../children.ts";
import { onWindows } from "../platform.ts";
import { inAct, simulatedProcess } from "../support.ts";
import { MENISK, TestMachine } from "./machine.ts";

const machine = new TestMachine();
const bare = mkdtempSync(join(tmpdir(), "menisk-bare-"));
afterAll(async () => {
  await machine.stop();
  rmSync(bare, { recursive: true });
});

test("explain on a machine with no queue creates nothing", async () => {
  const told = await machine.result(machine.menisk("explain", "--", "bun", "test", "a.test.ts"));
  expect(told.code).toBe(0);
  expect(told.output).toContain("class: bun test");
  expect(told.output).toContain("folder: ");
  expect(existsSync(join(machine.home, ".menisk", "queue.db"))).toBe(false);
  expect(readdirSync(join(machine.home, ".menisk"))).toEqual(["rules.json"]);
});

test("explain on a home that has no folder of Menisk makes none", async () => {
  const child = Bun.spawn([...MENISK, "explain", "--", "true"], {
    env: {
      ...process.env,
      ...homeEnv(bare),
      MENISK_JOB: undefined,
      MENISK_NO_UPDATE_CHECK: "1",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  await child.exited;
  expect(readdirSync(bare)).toEqual([]);
});

/** Another process holds the queue: every waiting job does, for a moment, each time it asks. */
function holding(): { release: () => void } {
  const path = join(machine.home, ".menisk", "queue.db");
  const store = new QueueStore(path, simulatedProcess());
  inAct(store, () => store.saveRun("a task", { peak: 1, passed: true }));
  store.close();
  const db = new Database(path);
  db.run("begin exclusive");
  return {
    release: () => {
      db.run("rollback");
      db.close();
    },
  };
}

test("explain waits for a queue that is held, and answers once it is free", async () => {
  const lock = holding();
  const asked = machine.menisk("explain", "--", "bun", "test", "a.test.ts");
  await Bun.sleep(700);
  lock.release();
  const told = await machine.result(asked);
  expect(told.errors).toBe("");
  expect(told.output).toContain("class: bun test");
  expect(told.code).toBe(0);
});

test("explain says in a sentence when the queue stays held", async () => {
  const lock = holding();
  try {
    const told = await machine.result(machine.menisk("explain", "--", "bun", "test", "a.test.ts"));
    expect(told.errors).toBe("menisk: the queue is busy, try again in a moment\n");
    expect(told.code).toBe(2);
  } finally {
    lock.release();
  }
}, 20_000);

test.each([
  ["empty", (path: string) => writeFileSync(path, "")],
  [
    "missing its table of runs",
    (path: string) => {
      const db = new Database(path);
      db.run("create table notes (id integer primary key)");
      db.close();
    },
  ],
])("explain with a queue file that is %s answers from the rule", async (_, make) => {
  const path = join(machine.home, ".menisk", "queue.db");
  rmSync(path, { force: true });
  make(path);
  const told = await machine.result(machine.menisk("explain", "--", "bun", "test", "a.test.ts"));
  expect([told.errors, told.code]).toEqual(["", 0]);
  expect(told.output).toContain("class: bun test");
});

/** Three runs of a script that lasts a second each, on a machine that may be busy. */
const THREE_RUNS = 60_000;

// The command is a script that starts with `#!/bin/sh`.
test.skipIf(onWindows)(
  "a command no rule describes learns its memory from the same program on other files",
  async () => {
    const script = join(machine.repository, "tool.sh");
    writeFileSync(script, "#!/bin/sh\nsleep 1\n", { mode: 0o755 });
    const explained = async (file: string) =>
      (await machine.result(machine.menisk("explain", "--", script, file))).output;
    expect(await explained("d.txt")).toContain("from its rule: not measured enough yet");

    for (const file of ["a.txt", "b.txt", "c.txt"]) {
      const ran = await machine.result(machine.menisk("run", "--", script, file));
      expect(ran.code).toBe(0);
    }
    const output = await explained("d.txt");
    expect(output).toContain("measured on commands like it");
    expect(output).toContain("lane: small jobs");
  },
  THREE_RUNS,
);
