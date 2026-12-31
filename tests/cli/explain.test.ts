import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openQueue } from "../../src/adapters/queue/queue-store.ts";
import { inAct, simulatedProcess, taskNamed } from "../support.ts";
import { MAIN, TestMachine } from "./machine.ts";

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
  const child = Bun.spawn([MAIN, "explain", "--", "true"], {
    env: { ...process.env, HOME: bare, MENISK_JOB: undefined, MENISK_NO_UPDATE_CHECK: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  await child.exited;
  expect(readdirSync(bare)).toEqual([]);
});

/** Another process holds the queue: every waiting job does, for a moment, each time it asks. */
function holding(): { release: () => void } {
  const path = join(machine.home, ".menisk", "queue.db");
  const store = openQueue(path, simulatedProcess());
  inAct(store, () => store.runs.saveRun(taskNamed("a task"), { peak: 1, showsNeed: true }));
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
});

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

test("a command no rule describes learns its memory from the same program on other files", async () => {
  const script = join(machine.repository, "tool.sh");
  writeFileSync(script, "#!/bin/sh\nsleep 1\n", { mode: 0o755 });
  const explained = async (file: string) =>
    (await machine.result(machine.menisk("explain", "--", script, file))).output;
  expect(await explained("d.txt")).not.toContain("memory:");

  for (const file of ["a.txt", "b.txt", "c.txt"]) {
    const ran = await machine.result(machine.menisk("run", "--", script, file));
    expect(ran.code).toBe(0);
  }
  const output = await explained("d.txt");
  expect(output).toContain("measured on commands like it");
  expect(output).toContain("lane: small jobs");
});

test("of a command it knows nothing of, explain says the one sentence that answers", async () => {
  const told = await machine.result(machine.menisk("explain", "--", "ls"));
  // The caller is `menisk` or its whole path, as the machine that runs this has it in its PATH or not.
  expect(told.output).toMatch(/Only .*\bmenisk"? run -- ls would queue it\./);
  expect(told.output).not.toMatch(/class:|memory:|lane:|limit:|folder:|rules read/);
});

test("with a rule of the person that did not match, explain also says the folder it was compared with", async () => {
  const ruled = new TestMachine([
    {
      class: "mix",
      why: "it builds",
      match: "^mix\\b",
      folder: "^web/",
      cost: 2,
      timeout: 30,
      cached: false,
    },
  ]);
  try {
    const told = await ruled.result(ruled.menisk("explain", "--", "mix", "compile"));
    expect(told.output).toContain("folder: the top of the repository");
    expect(told.output).not.toMatch(/class:|memory:|lane:|limit:/);
  } finally {
    await ruled.stop();
  }
});

test.each([
  ["npm test", "Your agent is told to queue npm test: it goes to the large jobs"],
  ["docker build .", "Your agent is not told to queue docker build .: its hook does not look"],
  ["npm frobnicate", "Your agent is not told to queue npm frobnicate: no rule describes it"],
  ["bun test a.test.ts", "Your agent is not told to queue bun test a.test.ts: it needs little"],
])("explain says first what the hook answers to %s", async (command, first) => {
  const told = await machine.result(machine.menisk("explain", "--", ...command.split(" ")));
  expect(told.output.startsWith(first)).toBe(true);
});

const queues = (command: string) => `Your agent is told to queue ${command}:`;
const silent = (command: string) => `Your agent is not told to queue ${command}:`;

/** The first line of each answer: one for each command that `explain` speaks of. */
const verdicts = async (...words: string[]) => {
  const told = await machine.result(machine.menisk("explain", "--", ...words));
  expect([told.errors, told.code]).toEqual(["", 0]);
  return told.output.split("\n").filter((line) => line.startsWith("Your agent"));
};

test.each([
  ["a list of values", "x=($(npm test)); echo a", [queues("npm test")]],
  ["a line that moves first", "cd app && npm test", [queues("npm test")]],
  [
    "two heavy commands",
    "npm test && npm run build",
    [queues("npm test"), queues("npm run build")],
  ],
  ["a line it is told nothing of", "echo a && ls", [silent("echo a"), silent("ls")]],
])("explain reads one argument as the shell line, as the hook does: %s", async (_, line, said) => {
  const lines = await verdicts(line);
  expect(lines.map((verdict, at) => verdict.slice(0, said[at]?.length))).toEqual(said);
});

test.each(["npm test 'a", "cd app"])("explain says it reads no command in %s", async (line) => {
  expect(await verdicts(line)).toEqual([
    `${silent(line)} its hook reads no command in this line (it cannot be read, as with a quote left open, or it starts no program).`,
  ]);
});

test("explain takes several arguments for the words of one command, whatever they hold", async () => {
  const [verdict, ...others] = await verdicts("echo", "a; npm test");
  expect(verdict).toStartWith(silent("echo a; npm test"));
  expect(others).toEqual([]);
});

test("explain shows several words as the line it read when they start no program", async () => {
  expect(await verdicts("cd", "web", "&&", "npm", "test")).toEqual([
    expect.stringContaining(`${silent("'cd' 'web' '&&' 'npm' 'test'")} its hook reads no command`),
  ]);
});
