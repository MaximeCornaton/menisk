import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { contentOf, readFolder } from "../../src/adapters/git.ts";
import { KEY_BYTES } from "../../src/adapters/hash.ts";
import { judgedCommand, namedCommand } from "../../src/app/known-command.ts";
import { lineOf } from "../../src/app/line-of.ts";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { parseJson } from "../../src/domain/json.ts";
import { FAKE_DIGEST, jsonAt, stringAt } from "../support.ts";
import { MAIN, TestMachine } from "./machine.ts";
import { reasonLines } from "./reason-lines.ts";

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

/** Runs the command and reads, while it runs and after it, what each table kept of it and what `menisk status` shows. */
async function runAndRead(command: readonly string[] = COMMAND) {
  const running = machine.start([MAIN, "run", "--", ...command]);
  let live: { task: string; line: string; class: string }[] = [];
  for (let tries = 0; live.length === 0 && tries < 200; tries++) {
    await Bun.sleep(50);
    live = machine.rows<{ task: string; line: string; class: string }>(
      "select task, line, class from job",
    );
  }
  // The check waits at its gate, long enough for its memory to be measured.
  const status = await machine.result(machine.meniskIn(machine.repository, "status"));
  await Bun.sleep(MEASURED_AFTER);
  await Bun.write(`${machine.log}.gate`, "");
  const ended = await machine.result(running);
  expect(ended.code).toBe(0);
  const job = live[0];
  if (!job) throw new Error("the job was never seen in the queue");
  return {
    job,
    status: status.output,
    runs: machine.rows<{ task: string }>("select task from run"),
    history: machine.rows<{ task: string }>("select task from history"),
    passes: machine.rows<{ content: string }>("select content from pass"),
  };
}

const shellLine = (command: readonly string[]) => command.map((word) => `'${word}'`).join(" ");
const hooked = (command: string) =>
  JSON.stringify({ cwd: machine.repository, tool_name: "Bash", tool_input: { command } });
const call = (command: readonly string[]) => hooked(shellLine(command));
const compound = (...commands: (readonly string[])[]) => hooked(commands.map(shellLine).join("; "));

/** The task of a command with no secret, as `menisk run` names it in the repository. */
async function taskOfPlain(command: readonly string[]) {
  const line = lineOf(command);
  const { location } = await judgedCommand(line, machine.repository, []);
  return namedCommand(line, location, FAKE_DIGEST).task.text;
}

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
  const { top } = await readFolder(machine.repository);
  const content = top && (await contentOf(task, top));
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

// The word of `env -S` holds variables and the command that follows them: the task, the line and the status all hide them.
// The one whose name says nothing stands first, which only the reading of the line can tell from a word: what follows the
// one that says a secret is hidden with its value, to the end of the word.
// The glued forms (`-Sapi_key=...`, `--split-string=...`) are read by the rows of the unit tests: the `env` of a system
// does not always take them.
test("a variable given inside the word of env -S is hidden from the job, the status and the history", async () => {
  const command = ["env", "-S", `conn=${SECRET} api_key=${SECRET} bun check.js wait`];
  const { job, status, runs, history } = await runAndRead(command);
  const kept = [text(job, "task"), text(job, "line"), status];
  for (const row of [...runs, ...history]) kept.push(row.task);
  for (const text of kept) expect(text).not.toContain(SECRET);
  for (const name of ["conn=#", "api_key=#"]) {
    expect(text(job, "line")).toContain(name);
    expect(status).toContain(name);
  }
});

test("a damaged key is a failure, never a new key: run says what to do, and the hook judges the line without history", async () => {
  await runAndRead();
  chmodSync(keyFile(), 0o600);
  await Bun.write(keyFile(), "short");
  const ran = await machine.result(machine.start([MAIN, "run", "--", ...COMMAND]));
  expect(ran.code).toBe(EXIT_CODES.forThePerson);
  expect(ran.errors).toContain(`${keyFile()} holds 5 bytes`);
  expect(ran.errors).toContain("delete it so that a new key is made");
  expect(ran.errors).not.toMatch(/^\s+at /m);
  expect(readFileSync(keyFile(), "utf8")).toBe("short");
  // Cold: the command is large with no history, and the reason says why it was not read against one.
  const hook = await machine.result(machine.start([MAIN, "hook"], { input: call(COMMAND) }));
  expect(hook.output).toContain("needs 4.0GB");
  expect(hook.output).toContain("judged without history");
  expect(hook.code).toBe(0);
  // On a line of several commands, the one with no secret keeps its history: taught small, it is let pass, and only
  // the one with a secret is refused. The damaged key is told once, after what is refused.
  const quiet = COMMAND.slice(2);
  teach(await taskOfPlain(quiet));
  const both = await machine.result(
    machine.start([MAIN, "hook"], { input: compound(quiet, COMMAND) }),
  );
  const reason = stringAt(
    jsonAt(parseJson(both.output), "hookSpecificOutput"),
    "permissionDecisionReason",
  );
  expect(reason.split("\n")).toEqual(
    reasonLines(
      expect.stringContaining("API_TOKEN="),
      expect.stringContaining("judged without history"),
    ),
  );
  const explained = await machine.result(
    machine.meniskIn(machine.repository, "explain", "--", ...COMMAND),
  );
  expect(explained.code).toBe(EXIT_CODES.forThePerson);
  expect(explained.errors).toContain(`${keyFile()} holds 5 bytes`);
  // The refusal says the line the agent has just written, its secret included: no file Menisk keeps holds it.
  expect(hook.output).toContain(COMMAND.join(" "));
  const folder = join(machine.home, ".menisk");
  const holding = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && readFileSync(join(folder, entry.name)).includes(SECRET))
    .map((entry) => entry.name);
  expect(holding).toEqual([]);
  // A line that is quick is let pass, as it would be with a key.
  const quick = await machine.result(
    machine.start([MAIN, "hook"], { input: call(["env", `API_TOKEN=${SECRET}`, "ls"]) }),
  );
  expect(quick).toEqual({ output: "", errors: "", code: 0 });
});

test("a command with no secret makes no key", async () => {
  const quiet = await machine.result(machine.start([MAIN, "run", "--", "bun", "--eval", "1"]));
  expect(quiet.code).toBe(0);
  expect(existsSync(keyFile())).toBe(false);
});
