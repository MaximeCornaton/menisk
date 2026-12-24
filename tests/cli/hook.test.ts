import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { preToolUseShape } from "../../src/adapters/agents/pre-tool-use-shape.ts";
import { clock } from "../../src/adapters/clock.ts";
import { thisProcess } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { judgedCommand, namedCommand } from "../../src/app/known-command.ts";
import { lineOf } from "../../src/app/line-of.ts";
import { addHook } from "../../src/domain/hook-file.ts";
import { JOB_VARIABLE, RUN_VARIABLE } from "../../src/domain/job-mark.ts";
import { isList, isObject, parseJson } from "../../src/domain/json.ts";
import { present } from "../../src/domain/present.ts";
import {
  at,
  FAKE_DIGEST,
  GONE_RUN,
  inAct,
  jsonAt,
  leftJob,
  simulatedProcess,
  stringAt,
} from "../support.ts";
import { MAIN, TestMachine } from "./machine.ts";

const RULES = [
  {
    class: "suite",
    why: "reason",
    match: "^bun test$",
    cost: 1,
    timeout: 5,
    cached: false,
    refused: "unless-allowed",
  },
];

let machine: TestMachine;
let queue: string;
beforeEach(() => {
  machine = new TestMachine(RULES);
  queue = join(machine.home, ".menisk", "queue.db");
  const store = new QueueStore(queue, simulatedProcess());
  inAct(store, () => {});
  store.close();
});
afterEach(() => machine.stop());

/** A PATH that finds `menisk`, as one where it is installed does. */
const withMenisk = () => {
  const bin = join(machine.home, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "menisk"), "#!/bin/sh\n", { mode: 0o755 });
  return `${bin}:${process.env.PATH}`;
};
const hook = (input: string, env: Record<string, string> = {}) =>
  machine.result(machine.start([MAIN, "hook"], { input, env: { PATH: withMenisk(), ...env } }));
const call = (command: string) =>
  JSON.stringify({ cwd: machine.repository, tool_name: "Bash", tool_input: { command } });
const PASSED = { output: "", errors: "", code: 0 };

async function reasonFor(command: string): Promise<string> {
  const { output, code } = await hook(call(command));
  const answer = jsonAt(parseJson(output), "hookSpecificOutput");
  expect([code, jsonAt(answer, "hookEventName"), jsonAt(answer, "permissionDecision")]).toEqual([
    0,
    "PreToolUse",
    "deny",
  ]);
  return stringAt(answer, "permissionDecisionReason");
}

test("a heavy command is refused, with what to put before it", async () => {
  expect(await reasonFor("git status && npx tsc --noEmit | tail -3")).toBe(
    "`npx tsc --noEmit` needs 4.0GB: put menisk run -- before it",
  );
  const path = join(machine.home, ".menisk", "rules.json");
  writeFileSync(path, JSON.stringify({ caller: "/tools/heavy.sh", rules: RULES }));
  expect(await reasonFor("cd $W; npx tsc")).toBe(
    "`npx tsc` needs 4.0GB: put /tools/heavy.sh before it",
  );
});

describe("the hook writes nothing", () => {
  const DENIED = "`npx tsc` needs 4.0GB: put menisk run -- before it";
  test.skipIf(globalThis.process.getuid?.() === 0)(
    "so a queue it cannot write is no reason to stop a command, and is left as it was",
    async () => {
      chmodSync(queue, 0o444);
      const before = readFileSync(queue);
      expect(await hook(call("npx tsc"))).toEqual(PASSED);
      expect(readFileSync(queue).equals(before)).toBe(true);
    },
  );

  test("so a queue that another process holds for writing still answers, at once", async () => {
    const db = new Database(queue);
    db.run("begin immediate");
    const started = Date.now();
    try {
      expect(await reasonFor("npx tsc")).toBe(DENIED);
    } finally {
      db.run("rollback");
      db.close();
    }
    // A write would have waited for the lock for seconds.
    expect(Date.now() - started).toBeLessThan(4_000);
  });

  test.each([
    ["empty", () => writeFileSync(queue, "")],
    [
      "missing its table of runs",
      () => {
        writeFileSync(queue, "");
        const db = new Database(queue);
        db.run("create table notes (id integer primary key)");
        db.close();
      },
    ],
  ])("a queue file that is %s is no history, and the command is still refused", async (_, make) => {
    rmSync(queue);
    make();
    expect(await reasonFor("npx tsc")).toBe(DENIED);
  });

  test("and one it cannot read in time fails in a sentence, at once, for a line that lets the command pass", async () => {
    const db = new Database(queue);
    db.run("begin exclusive");
    const started = Date.now();
    try {
      const told = await hook(call("npx tsc"));
      expect(told).toEqual({
        output: "",
        errors: "menisk: the queue is busy, try again in a moment\n",
        code: 1,
      });
    } finally {
      db.run("rollback");
      db.close();
    }
    expect(Date.now() - started).toBeLessThan(4_000);
  });
});

/** What a heavy program of the tests says once it is started. */
const STARTED = "started";
/** Programs of the forms that a system may lack: each is stood in for by one that only says it was started. */
const MAY_BE_MISSING = ["timeout", "gtimeout", "stdbuf", "caffeinate", "parallel", "time"];

/**
 * Does what a refusal says to a line, and runs it in a shell: Menisk is put before the command it shows, and the heavy
 * program is a stub. It starts, or the advice could not be followed.
 */
async function startedAsAdvised(line: string, reason: string) {
  const shown = stringAt(reason.match(/^`(?<command>[^`]+)`/)?.groups, "command");
  const bin = join(machine.home, "stubs");
  mkdirSync(bin, { recursive: true });
  const stub = `#!/bin/sh\necho ${STARTED}\n`;
  for (const name of ["npx", ...MAY_BE_MISSING.filter((program) => !Bun.which(program))])
    writeFileSync(join(bin, name), stub, { mode: 0o755 });
  const at = line.indexOf(present(shown.split(" ")[0], "first word of the advice"));
  const advised = `${line.slice(0, at)}"${MAIN}" run -- ${line.slice(at)}`
    .replace("/usr/bin/time", "time")
    .replace("npx", join(bin, "npx"));
  return machine.result(
    machine.start(["bash", "-c", advised], {
      input: "a\n",
      env: { PATH: `${bin}:${process.env.PATH}` },
    }),
  );
}

// One line, each wrapper of the table in turn: the hook judges the command behind it, and says the line as it was written (the shell has already taken the quotes off).
describe("a wrapper does not hide the command behind it", () => {
  const FORMS = [
    "nice -n 5 CMD",
    "nice --10 CMD",
    "timeout -vk 5 60 CMD",
    "timeout -k 5s 600 CMD",
    "gtimeout 600 CMD",
    "nohup CMD",
    "xargs -0rn1 CMD",
    "caffeinate -dims CMD",
    "exec CMD",
    "exec -aname CMD",
    "exec -la name CMD",
    "command CMD",
    "caffeinate -t 5 CMD",
    "stdbuf -oL CMD",
    "time -p CMD",
    "/usr/bin/time -p -o out.txt CMD",
    "env -i A=1 CMD",
    "env -S 'A=1 CMD'",
    "xargs -n 1 -P 1 CMD",
    "find . -exec CMD {} +",
    "parallel -j 1 CMD ::: a",
    "parallel -j 1 -n 1 -k CMD ::: a",
    "nice -n 5 timeout 600 CMD",
    "env A=1 nice CMD",
    "cd . && nice CMD",
  ];

  /** The words of the shell that stand before the command are not shown: Menisk is put after them. */
  const shownOf = (line: string) =>
    line
      .replace(/^(cd \. && |exec (-aname |-la name )?|command |time -p )/, "")
      .replaceAll("'", "");

  test.each(FORMS)("%s: a long command is refused, and starts as advised", async (form) => {
    const line = form.replace("CMD", "npx tsc");
    const reason = await reasonFor(line);
    expect(reason).toBe(`\`${shownOf(line)}\` needs 4.0GB: put menisk run -- before it`);
    const { output, code } = await startedAsAdvised(line, reason);
    expect([output, code]).toEqual([expect.stringContaining(STARTED), 0]);
  });

  // Before a group or a negation `time` is a word of the shell, as `if` is: the command is what it times.
  test.each(["time { CMD; }", "time ! CMD"])("%s is read as the command it times", async (form) => {
    const line = form.replace("CMD", "npx tsc");
    const reason = await reasonFor(line);
    expect(reason).toBe("`npx tsc` needs 4.0GB: put menisk run -- before it");
    // `!` turns the code of what it times.
    expect((await startedAsAdvised(line, reason)).output).toContain(STARTED);
    expect(await hook(call(form.replace("CMD", "bun test a.test.ts")))).toEqual(PASSED);
  });

  test.each(FORMS)("%s: a quick one passes", async (form) => {
    expect(await hook(call(form.replace("CMD", "bun test a.test.ts")))).toEqual(PASSED);
  });

  // A form the table cannot place is judged as written, and as written it is not a known program: in doubt it passes.
  test.each([
    "command -v tsc",
    "env -C d npx tsc",
    "env -P /x npx tsc",
    "xargs",
    "xargs -i npx tsc",
    "xargs -P 4 npx tsc",
    "find . -execdir npx tsc {} +",
    "find . -exec npx tsc {} + -exec npx eslint {} +",
    "parallel -j4 npx tsc ::: a",
    "parallel --wd d -j 1 npx tsc ::: a",
    "parallel -j 1 'npx tsc {}' ::: a",
  ])("%s passes", async (line) => {
    expect(await hook(call(line))).toEqual(PASSED);
  });
});

test("a computed word is unknown, not the cheapest: the files xargs reads are not one test file", async () => {
  expect(await reasonFor("git ls-files | xargs npx vitest run")).toBe(
    "`xargs npx vitest run` needs 4.0GB: put menisk run -- before it",
  );
  expect(await reasonFor("for f in a b; do npx vitest run $f; done")).toBe(
    "`npx vitest run $f` needs 4.0GB: put menisk run -- before it",
  );
});

test("one the queue refuses is refused with its reason, whatever it needs", async () => {
  expect(await reasonFor("bun test; npx tsc")).toBe(
    "`bun test` is refused: reason\n`npx tsc` needs 4.0GB: put menisk run -- before it",
  );
});

test.each([
  "git status",
  "tsc --version",
  "menisk run -- npx tsc",
  "/tools/heavy.sh npx tsc",
  "echo 'npx tsc'",
  "npx tsc 'unfinished",
  "bun scripts/unknown.ts",
  "timeout 900 $H npx tsc",
])("passes without a word: %s", async (command) => {
  expect(await hook(call(command))).toEqual(PASSED);
});

/** The task `menisk run` would name for this command in the repository of the machine. */
async function taskIn(command: string[]) {
  const line = lineOf(command);
  const { location } = await judgedCommand(line, machine.repository, []);
  return namedCommand(line, location, FAKE_DIGEST).task;
}

/** A `menisk run` that lives, this test process, and one that is gone. */
const { pid, born } = thisProcess();
const LIVING = `${pid}@${born}`;
const GONE = `${GONE_RUN.pid}@${GONE_RUN.born}`;

test("so does a command inside a job that runs: its run lives, or the row it names does", async () => {
  expect(await hook(call("npx tsc"), { [RUN_VARIABLE]: LIVING })).toEqual(PASSED);
  const id = machine.leaveOneBehind(0);
  expect(await hook(call("npx tsc"), { [JOB_VARIABLE]: String(id) })).toEqual(PASSED);
});

test.each<Record<string, string>>([
  { [JOB_VARIABLE]: "1" },
  { [JOB_VARIABLE]: "rubbish" },
  { [RUN_VARIABLE]: GONE },
])("a mark that names nothing alive does not silence it: %p", async (env) => {
  const { output } = await hook(call("npx tsc"), env);
  expect(output).toContain("needs 4.0GB");
});

test("a row that nobody has swept yet does not silence it", async () => {
  const store = new QueueStore(queue, simulatedProcess());
  const id = inAct(store, () => {
    const id = store.add(leftJob(0, clock.now()));
    store.start(id, 1, clock.now());
    return id;
  });
  store.close();
  const { output } = await hook(call("npx tsc"), { [JOB_VARIABLE]: String(id) });
  expect(output).toContain("needs 4.0GB");
});

test("so does a command its own runs have measured small", async () => {
  expect(await reasonFor("npx tsc")).toContain("4.0GB");
  const store = new QueueStore(queue, simulatedProcess());
  const task = await taskIn(["npx", "tsc"]);
  for (let run = 0; run < 3; run++)
    inAct(store, () => store.saveRun(task, { peak: 0.5, passed: true }));
  store.close();
  expect(await hook(call("npx tsc"))).toEqual(PASSED);
});

test("a command no rule describes is as large as the commands like it have measured", async () => {
  const store = new QueueStore(queue, simulatedProcess());
  const teach = async (file: string, peak: number) => {
    const task = await taskIn(["bunx", "cowsay", file]);
    inAct(store, () => store.saveRun(task, { peak, passed: true }));
  };
  for (const file of ["a.txt", "b.txt", "c.txt"]) await teach(file, 5);
  store.close();
  expect(await reasonFor("bunx cowsay d.txt")).toBe(
    "`bunx cowsay d.txt` needs 5.0GB: put menisk run -- before it",
  );
  expect(await hook(call("bunx moo d.txt"))).toEqual(PASSED);
});

test("Menisk broken says why on stderr and exits 1: the hook line turns that into a silent pass", async () => {
  const broken = async (input: string) => {
    const { output, errors, code } = await hook(input);
    expect([output, code]).toEqual(["", 1]);
    expect(errors).toStartWith("menisk: ");
  };
  await broken("not json");
  writeFileSync(join(machine.home, ".menisk", "rules.json"), "{");
  await broken(call("npx tsc"));
});

test("a question that no agent known asks passes in silence", async () => {
  for (const input of [
    "{}",
    JSON.stringify({ command: "pnpm type-check", cwd: "/", sandbox: false }),
  ]) {
    expect(await hook(input)).toEqual({ output: "", errors: "", code: 0 });
  }
});

describe("the settings of Claude Code", () => {
  const settings = addHook(preToolUseShape, {});
  if (settings.status !== "added") throw new Error("the hook was not added");
  type Hook = { type: string; command: string; timeout: number };
  type Group = { matcher: string; hooks: Hook[] };
  const isHook = (value: unknown): value is Hook =>
    isObject(value) &&
    typeof value.type === "string" &&
    typeof value.command === "string" &&
    typeof value.timeout === "number";
  const isGroup = (value: unknown): value is Group =>
    isObject(value) &&
    typeof value.matcher === "string" &&
    isList(value.hooks) &&
    value.hooks.every(isHook);
  const groups = isObject(settings.settings.hooks) ? settings.settings.hooks.PreToolUse : undefined;
  if (!isList(groups) || !groups.every(isGroup))
    throw new Error("the hook is not in a group of PreToolUse");
  const { matcher, hooks } = at(groups, 0);
  const { type, command, timeout } = at(hooks, 0);

  /** Runs the command of the setting with this program in place of menisk. */
  async function withProgram(script: string | undefined) {
    const program = join(machine.home, ".local", "bin", "menisk");
    if (script !== undefined) {
      mkdirSync(dirname(program), { recursive: true });
      writeFileSync(program, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    }
    const line = command;
    return machine.result(machine.start(["/bin/sh", "-c", line], { input: call("npx tsc") }));
  }

  test("call the hook before each Bash command, and wait 2 seconds at most", async () => {
    expect([matcher, type, timeout]).toEqual(["Bash", "command", 2]);
    const { output, code } = await withProgram(`exec "${MAIN}" "$@"`);
    expect([jsonAt(parseJson(output), "hookSpecificOutput", "permissionDecision"), code]).toEqual([
      "deny",
      0,
    ]);
  });

  test.each([
    ["that does not know the hook", "echo unknown; exit 2"],
    ["that crashes", "kill -SEGV $$"],
    ["that is missing", undefined],
  ])("block nothing with a program %s: exit 0", async (_, script) => {
    expect((await withProgram(script)).code).toBe(0);
  });
});
