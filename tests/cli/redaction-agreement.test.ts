import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { contentOf } from "../../src/adapters/git.ts";
import { KEY_BYTES } from "../../src/adapters/hash.ts";
import { stringAt } from "../support.ts";
import { MAIN, TestMachine } from "./machine.ts";

// Real processes, on a machine that may be busy.
setDefaultTimeout(90_000);

/**
 * One command, three readers: `menisk run` names it when it stores it, the hook and `menisk explain` when they look for
 * what it taught. They must name it the same, secret included, or the runs of a command teach nothing to the
 * hook that refuses it. Each is the real program, on one machine's home.
 */
const SECRET = "fake-agreement-secret-0001";
const COMMAND = ["env", `API_TOKEN=${SECRET}`, "bun", "check.js", "wait"];
const LARGE = 4;
const RULES = [
  { class: "agree", why: "w", match: "^bun check\\.js", cost: LARGE, timeout: 5, cached: true },
];
/** Milliseconds a job lives for its peak to be read. */
const MEASURED_AFTER = 1500;
const SEEDED_PEAK = 0.1;
const SEEDED_RUNS = 3;

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine(RULES);
});
afterEach(() => machine.stop());

const queue = () => join(machine.home, ".menisk", "queue.db");
const keyFile = () => join(machine.home, ".menisk", "digest.key");
const text = (row: unknown, name: string): string => stringAt(row, name);

/** Runs the command and reads, while it runs and after it, what each table kept of it. */
async function runAndRead() {
  const running = machine.start([MAIN, "run", "--", ...COMMAND]);
  let live: { task: string; line: string; class: string }[] = [];
  for (let tries = 0; live.length === 0 && tries < 200; tries++) {
    await Bun.sleep(50);
    if (existsSync(queue()))
      live = machine.rows<{ task: string; line: string; class: string }>(
        "select task, line, class from job",
      );
  }
  // The check waits at its gate, long enough for its memory to be measured.
  await Bun.sleep(MEASURED_AFTER);
  await Bun.write(`${machine.log}.gate`, "");
  const ended = await machine.result(running);
  expect(ended.code).toBe(0);
  const job = live[0];
  if (!job) throw new Error("the job was never seen in the queue");
  return {
    job,
    runs: machine.rows<{ task: string }>("select task from run"),
    history: machine.rows<{ task: string }>("select task from history"),
    passes: machine.rows<{ content: string }>("select content from pass"),
  };
}

const call = (command: readonly string[]) =>
  JSON.stringify({
    cwd: machine.repository,
    tool_name: "Bash",
    tool_input: { command: command.map((word) => `'${word}'`).join(" ") },
  });

/** Teaches the queue that this task is small, as three runs would. */
function teach(task: string) {
  const db = new Database(queue());
  for (let run = 0; run < SEEDED_RUNS; run++)
    db.query("insert into run (task, shape, peak, passed) values (?, ?, ?, 1)").run(
      task,
      task,
      SEEDED_PEAK,
    );
  db.close();
}

test("run, the hook and explain name one command by one task, and none keeps its secret", async () => {
  const { job, runs, history, passes } = await runAndRead();
  const task = text(job, "task");
  expect(task).not.toContain(SECRET);
  expect(text(job, "line")).not.toContain(SECRET);
  expect(runs.map((row) => row.task)).toEqual([task]);
  expect(history.map((row) => row.task)).toEqual([task]);

  // The rule and the pass agree: the class the job was given is the class explain says, and the pass kept is
  // the one a pass of that task keys.
  expect(text(job, "class")).toBe("agree");
  const content = await contentOf(task, machine.repository);
  if (!content) throw new Error("git told nothing of the repository");
  expect(passes.map((row) => row.content)).toEqual([content.key]);

  // The run wrote the key, once, for its owner alone.
  expect(readFileSync(keyFile()).length).toBe(KEY_BYTES);
  expect(statSync(keyFile()).mode & 0o777).toBe(0o600);

  // Asked of the hook and of explain with nothing learned, the command is large. After the task the run named is
  // taught, both find it: a task they name differently would not be found.
  const refused = await machine.result(machine.start([MAIN, "hook"], { input: call(COMMAND) }));
  expect(refused.output).toContain("needs 4.0GB");
  const explained = await machine.result(
    machine.meniskIn(machine.repository, "explain", "--", ...COMMAND),
  );
  expect(explained.output).toContain("class: agree");
  expect(explained.output).toContain("pass: kept");
  expect(explained.output).toContain("from its rule");

  new Database(queue()).run("delete from run");
  teach(task);
  const hook = await machine.result(machine.start([MAIN, "hook"], { input: call(COMMAND) }));
  expect(hook).toEqual({ output: "", errors: "", code: 0 });
  const taught = await machine.result(
    machine.meniskIn(machine.repository, "explain", "--", ...COMMAND),
  );
  expect(taught.output).toContain("the highest of its last runs here");

  // Another secret is another task: what was taught for this one says nothing of it.
  const other = [...COMMAND];
  other[1] = "API_TOKEN=fake-another-secret-0002-longer";
  const unknown = await machine.result(machine.start([MAIN, "hook"], { input: call(other) }));
  expect(unknown.output).toContain("needs 4.0GB");
});

test("a damaged key is a failure, never a new key: run stops, and the hook lets the command pass", async () => {
  await runAndRead();
  chmodSync(keyFile(), 0o600);
  await Bun.write(keyFile(), "short");
  const ran = await machine.result(machine.start([MAIN, "run", "--", ...COMMAND]));
  expect(ran.code).not.toBe(0);
  expect(ran.errors).toContain("holds 5 bytes");
  expect(readFileSync(keyFile(), "utf8")).toBe("short");
  const hook = await machine.result(machine.start([MAIN, "hook"], { input: call(COMMAND) }));
  expect(hook.output).toBe("");
  expect(hook.code).not.toBe(2);
});

test("a command with no secret makes no key", async () => {
  const quiet = await machine.result(machine.start([MAIN, "run", "--", "bun", "--eval", "1"]));
  expect(quiet.code).toBe(0);
  expect(existsSync(keyFile())).toBe(false);
});
