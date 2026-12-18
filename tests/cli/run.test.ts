import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readCapacity } from "../../src/adapters/machine.ts";
import { startTimes } from "../../src/adapters/processes.ts";
import { bun, forShell, parentOf, SH, WAIT } from "../children.ts";
import { until } from "../until.ts";
import { MAIN, TestMachine } from "./machine.ts";

// These tests run real processes, on a machine that may be busy.
setDefaultTimeout(60_000);

const RULE = { why: "reason", cost: 1, timeout: 5, cached: false };
const RULES = [
  { ...RULE, class: "suite", match: "^suite", refused: "unless-allowed" },
  { ...RULE, class: "check", match: "check\\.js", cached: true },
];

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine(RULES);
});
afterEach(() => machine.stop());

const run = (...args: string[]) => machine.result(machine.menisk("run", ...args));
const sh = (script: string) => ["--", SH, "-c", script];
/** A command made of bun, for what needs no shell: it writes its pid in the log, then waits. */
const LOG_PID = `require("node:fs").appendFileSync(process.env.LOG, process.pid + "\\n");`;
const waiting = (...children: string[]) => ["--", ...bun(`${LOG_PID} ${parentOf(...children)}`)];
const WINDOWS = process.platform === "win32";
const alive = (pids: number[]) => pids.filter((pid) => startTimes(pids).has(pid));

describe("what passes through", () => {
  test("the input, the two outputs and the exit code", async () => {
    const child = machine.start(
      [process.execPath, "--no-env-file", MAIN, "run", ...sh("cat; echo problem >&2; exit 7")],
      {
        input: "hello",
      },
    );
    expect(await machine.result(child)).toEqual({ output: "hello", errors: "problem\n", code: 7 });
  });

  test("the code of a command killed by a signal, and of one that does not exist", async () => {
    // Windows has no signal to be killed by, and no code that says so.
    if (!WINDOWS) expect((await run(...sh("kill -9 $$"))).code).toBe(137);
    expect((await run("--", "no-such-command")).code).toBe(127);
  });

  test("the environment of the caller, not the .env of the folder", async () => {
    writeFileSync(join(machine.repository, ".env"), "SECRET=leaked");
    const { output } = await run(...sh("echo [$SECRET] $VITEST_MAX_FORKS"));
    expect(output).toBe(`[] ${readCapacity().workers}\n`);
  });
});

test("jest is told the workers this Mac allows", async () => {
  const jest = join(machine.repository, "jest.js");
  writeFileSync(jest, 'console.log(process.argv.slice(2).join(" "));');
  expect((await run("--", process.execPath, jest, "a.test.ts")).output).toBe(
    `a.test.ts --maxWorkers=${readCapacity().workers}\n`,
  );
});

describe("what stops a job", () => {
  test("the time limit gives 124", async () => {
    const { code, errors } = await run("--timeout", "0.01", ...sh("sleep 60"));
    expect(code).toBe(124);
    expect(errors).toContain("stopped after 0.01 min");
  });

  test("stopping the wrapper stops the whole tree", async () => {
    // The command, a child of it, and a child of that child: three that wait.
    const child = `${LOG_PID} ${parentOf(`${LOG_PID} ${WAIT}`)}`;
    const wrapper = machine.menisk("run", ...waiting(child));
    const pids = await until(() => machine.logged().length === 3 && machine.logged().map(Number));
    expect(alive(pids)).toEqual(pids);
    wrapper.kill("SIGTERM");
    // A signal ends a process with 128 and its number on macOS and Linux, not on Windows.
    const code = await wrapper.exited;
    if (!WINDOWS) expect(code).toBe(143);
    // Windows closes the job of the command a moment after its parent has ended.
    await until(() => alive(pids).length === 0);
    expect(alive(pids)).toEqual([]);
  });

  test("a refused command does not run, unless the caller may", async () => {
    const refused = await run("--", "suite");
    expect(refused).toEqual({ output: "", errors: "menisk: refused, reason\n", code: 2 });
    expect((await run("--allow-refused", "--", "suite")).code).toBe(127);
  });

  test("a time limit above a day is refused before anything runs", async () => {
    const { code, errors } = await run("--timeout", "40000", ...sh("echo ran >> $LOG"));
    expect(code).toBe(2);
    expect(errors).toContain("--timeout takes at most 1440 minutes");
    expect(machine.logged()).toEqual([]);
  });
});

describe("the place of a job", () => {
  test("two jobs that do not fit together run one after the other", async () => {
    const job = ["--cost", "1000", ...sh("echo start >> $LOG; sleep 0.5; echo end >> $LOG")];
    const codes = await Promise.all([run(...job), run(...job)]);
    expect(codes.map((one) => one.code)).toEqual([0, 0]);
    expect(machine.logged()).toEqual(["start", "end", "start", "end"]);
  });

  test("the status shows who runs and who waits; a stopped waiter leaves", async () => {
    machine.menisk("run", "--cost", "1000", ...sh("echo start >> $LOG; sleep 60"));
    await until(() => machine.logged().length === 1);
    const waiter = machine.menisk("run", "--cost", "2", ...sh("true"));
    const reader = waiter.stderr.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain(
      "waiting with the large jobs, place 1",
    );
    const large = async () => (await machine.status()).lanes.find((one) => one.lane === "large");
    expect(await large()).toMatchObject({
      running: [{ estimate: 1000, folder: expect.stringContaining("repository") }],
      waiting: [{ estimate: 2 }],
    });
    waiter.kill("SIGTERM");
    expect(await waiter.exited).toBe(143);
    expect((await large())?.waiting).toEqual([]);
  });

  // On macOS and Linux the command outlives its wrapper, and keeps its place. On Windows it ends
  // with it: the system that starts a process there puts it in a job that closes with its parent.
  const place = () =>
    machine.status().then(({ lanes }) => lanes.find((one) => one.lane === "large"));

  test("a wrapper killed outright leaves its place to the command it started", async () => {
    const holder = machine.menisk("run", "--cost", "1000", ...waiting());
    const [orphan = 0] = await until(() => machine.logged().length === 1 && machine.logged());
    // The memory of the command is told once its place is recorded.
    while (!(await place())?.running[0]?.used) await Bun.sleep(50);
    holder.kill("SIGKILL");
    await holder.exited;
    if (WINDOWS) {
      await until(() => alive([Number(orphan)]).length === 0);
    } else {
      expect(await place()).toMatchObject({ running: [{ estimate: 1000 }] });
      process.kill(Number(orphan), "SIGKILL");
    }
    expect((await run("--cost", "1000", ...sh("true"))).code).toBe(0);
    expect(await place()).toMatchObject({ running: [], waiting: [] });
  });

  test("that command is stopped at its time limit, and the next job starts", async () => {
    const holder = machine.menisk(
      "run",
      "--cost",
      "1000",
      "--timeout",
      "0.05",
      ...waiting(`${LOG_PID} ${WAIT}`),
    );
    // The command and the child it started: both write their pid.
    const pids = await until(() => machine.logged().length === 2 && machine.logged().map(Number));
    // Its place is recorded before its memory is told.
    const used = async () => (await machine.status()).lanes[1]?.running[0]?.used;
    while (!(await used())) await Bun.sleep(50);
    holder.kill("SIGKILL");
    await holder.exited;
    if (!WINDOWS) expect(alive(pids)).toEqual(pids);
    expect((await run("--cost", "1000", ...sh("true"))).code).toBe(0);
    expect(alive(pids)).toEqual([]);
  });
});

describe("a job inside a job", () => {
  const inside = (...args: string[]) => [
    process.execPath,
    "--no-env-file",
    MAIN,
    "run",
    "--cost",
    "1000",
    ...args,
  ];

  test("runs at once in the place of its parent, at every depth", async () => {
    const nested = inside("--", ...inside(...sh("echo in >> $LOG; exit 6")));
    const { code, errors } = await run("--cost", "1000", "--timeout", "0.5", "--", ...nested);
    expect({ code, errors }).toEqual({ code: 6, errors: "" });
    expect(machine.logged()).toEqual(["in"]);
    const { lanes } = await machine.status();
    expect(lanes.flatMap((lane) => [...lane.running, ...lane.waiting])).toEqual([]);
  });

  test("does not free the place of its parent", async () => {
    const script = `"${forShell(process.execPath)}" --no-env-file "$0" run -- true; echo after >> $LOG; sleep 60`;
    machine.menisk("run", "--cost", "1000", "--", SH, "-c", script, MAIN);
    await until(() => machine.logged().length === 1);
    const { lanes } = await machine.status();
    expect(lanes.map((lane) => lane.running.length)).toEqual([0, 1]);
  });

  test("keeps the refusals and the time limit", async () => {
    expect(
      (await run("--", process.execPath, "--no-env-file", MAIN, "run", "--", "suite")).code,
    ).toBe(2);
    expect((await run("--", ...inside("--timeout", "0.01", ...sh("sleep 60")))).code).toBe(124);
  });

  test("does not wait for the same check, which may be its parent", async () => {
    const check = ["bun", "check.js"];
    const parent = [
      process.execPath,
      "--no-env-file",
      MAIN,
      "run",
      "--timeout",
      "0.5",
      "--",
      ...check,
    ];
    // The content of both is the same: the parent is this very check, wrapped in itself.
    writeFileSync(
      join(machine.repository, "check.js"),
      `const inner = process.env.INNER;
       if (!inner) process.exit(Bun.spawnSync(${JSON.stringify(parent)}, { env: { ...process.env, INNER: "1" } }).exitCode);
       require("node:fs").appendFileSync(process.env.LOG, "inner\\n");`,
    );
    expect((await run("--timeout", "0.5", "--", ...check)).code).toBe(0);
    expect(machine.logged()).toEqual(["inner"]);
  });

  test("a job that no longer runs gives no place", async () => {
    machine.menisk("run", "--cost", "1000", ...sh("echo start >> $LOG; sleep 60"));
    await until(() => machine.logged().length === 1);
    const late = machine.start(inside(...sh("true")), { env: { MENISK_JOB: "999" } });
    const told = new TextDecoder().decode((await late.stderr.getReader().read()).value);
    expect(told).toContain("waiting with the large jobs, place 1");
  });
});

describe("the memory a command needs", () => {
  const explained = async (...command: string[]) =>
    (await machine.result(machine.menisk("explain", "--", ...command))).output;

  test("is measured on its own runs, not on those of its class", async () => {
    const hold = (megabytes: number) => [
      process.execPath,
      "-e",
      `globalThis.held = Buffer.alloc(${megabytes} * 1024 ** 2, 1); await Bun.sleep(700);`,
    ];
    // Shorter than one sample of the past: only the first ones see it.
    for (let pass = 0; pass < 3; pass++) await run("--", ...hold(200));
    expect(await explained(...hold(200))).toMatch(/estimate {2}0\.[2-4] GB, highest of its last/);
    expect(await explained(...hold(300))).toContain("estimate  4.0 GB, from its rule");
  });

  test("a job stopped on request teaches nothing", async () => {
    // Made of bun, which ends with its wrapper on every system: a `sleep` left behind would keep the place.
    const command = bun(`${LOG_PID} ${WAIT}`);
    for (let pass = 1; pass <= 3; pass++) {
      const stopped = machine.menisk("run", "--", ...command);
      await until(() => machine.logged().length === pass);
      stopped.kill("SIGTERM");
      await stopped.exited;
    }
    expect(await explained(...command)).toContain("estimate  4.0 GB, from its rule");
  });
});

test("the exit code is the one of the command, whatever happens to the queue", async () => {
  const { code, errors } = await run(
    ...sh('sleep 0.5; echo garbage > "$HOME/.menisk/queue.db"; exit 7'),
  );
  expect(code).toBe(7);
  expect(errors).toContain("the queue has not recorded this job");
});

describe("the same check on the same content", () => {
  const check = (does = "pass") => ["--", "bun", "check.js", does];

  test("a pass is not run again, until a file changes", async () => {
    expect((await run(...check())).code).toBe(0);
    const again = await run(...check());
    expect(again.code).toBe(0);
    expect(again.errors).toContain("already passed on this content");
    expect(machine.logged()).toHaveLength(1);
    writeFileSync(join(machine.repository, "file.txt"), "two");
    await run(...check());
    expect(machine.logged()).toHaveLength(2);
  });

  test("--fresh runs it again, and its failure takes the pass back", async () => {
    await run(...check());
    expect((await run("--fresh", ...check())).code).toBe(0);
    expect(machine.logged()).toHaveLength(2);
    writeFileSync(`${machine.log}.broken`, "");
    expect((await run("--fresh", ...check())).code).toBe(3);
    rmSync(`${machine.log}.broken`);
    await run(...check());
    expect(machine.logged()).toHaveLength(4);
  });

  test("a failure is never kept, nor what a shell gives", async () => {
    for (const command of [check("fail"), sh("cd . && bun check.js")]) {
      await run(...command);
      await run(...command);
    }
    expect(machine.logged()).toHaveLength(4);
  });

  test("a pass on files that changed during the run is not kept", async () => {
    await run(...check("fix"));
    writeFileSync(join(machine.repository, "file.txt"), "one");
    await run(...check("fix"));
    expect(machine.logged()).toHaveLength(2);
  });

  // A file the owner cannot read is a POSIX mode: on Windows nothing makes one with the system calls of a test.
  test.skipIf(WINDOWS)(
    "a file that cannot be read does not stop the check, whose pass is not kept",
    async () => {
      writeFileSync(join(machine.repository, "secret.txt"), "", { mode: 0 });
      for (let pass = 1; pass <= 2; pass++) {
        expect(await run(...check())).toEqual({ output: "", errors: "", code: 0 });
        expect(machine.logged()).toHaveLength(pass);
      }
    },
  );

  test("a second caller waits for the run in flight, and takes its pass", async () => {
    const first = run(...check("wait"));
    await until(() => machine.logged().length === 1);
    const second = machine.menisk("run", ...check("wait"));
    const told = new TextDecoder().decode((await second.stderr.getReader().read()).value);
    expect(told).toContain("already in the queue for this content");
    writeFileSync(`${machine.log}.gate`, "");
    expect([(await first).code, await second.exited]).toEqual([0, 0]);
    expect(machine.logged()).toHaveLength(1);
  });

  test("two at once run once", async () => {
    const results = await Promise.all([run(...check()), run(...check())]);
    expect(results.map((one) => one.code)).toEqual([0, 0]);
    expect(machine.logged()).toHaveLength(1);
  });

  test("two at once that fail both run, so each caller sees why", async () => {
    const results = await Promise.all([run(...check("fail")), run(...check("fail"))]);
    expect(results.map((one) => one.code)).toEqual([3, 3]);
    expect(machine.logged()).toHaveLength(2);
  });
});

describe("the rules file", () => {
  const file = () => join(machine.home, ".menisk", "rules.json");
  const told = async (...args: string[]) => (await machine.result(machine.menisk(...args))).output;

  test("a wrong one stops every job with a clear message, and status says it", async () => {
    writeFileSync(file(), '{"rules": [{}]}');
    const { code, errors } = await run("--", "true");
    expect(code).toBe(2);
    expect(errors).toContain('rules.json: rule 1: "class" must be a text');
    expect(await told("status")).toContain("no new job can start: ");
  });

  test("status and explain say when only the general rules apply", async () => {
    const notice = "only the general rules apply";
    expect(await told("status")).not.toContain(notice);
    expect(await told("explain", "--", "true")).not.toContain(notice);
    rmSync(file());
    expect(await told("status")).toContain(notice);
    expect(await told("explain", "--", "true")).toContain(notice);
    expect(JSON.parse(await told("status", "--json")).notice).toContain(notice);
  });
});
