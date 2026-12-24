import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readCapacity } from "../../src/adapters/machine.ts";
import { startTimes } from "../../src/adapters/processes.ts";
import { QueueStore } from "../../src/adapters/queue-store.ts";
import { parseJson } from "../../src/domain/json.ts";
import { bun, SH, WAIT } from "../children.ts";
import { onWindows, POSIX_MODES } from "../platform.ts";
import { runGit } from "../repository.ts";
import { inAct, simulatedProcess, stringAt } from "../support.ts";
import { until } from "../until.ts";
import { HAS_TERMINAL_TOOL, MAIN, MENISK, SLOW_GIT, TestMachine } from "./machine.ts";
import { everyClauseShape, shapeOf } from "./reasons.ts";

// These tests run real processes, on a machine that may be busy.
setDefaultTimeout(60_000);

/** Milliseconds `menisk run` may take to give the result of a command that ends at once: bun starts twice, with a busy machine in mind. */
const RETURNS_WITHIN = 20_000;

const RULE = { why: "reason", cost: 1, timeout: 5, cached: false };
const RULES = [
  { ...RULE, class: "suite", match: "suite", refused: "unless-allowed" },
  { ...RULE, class: "check", match: "check\\.js", cached: true },
];

let machine: TestMachine;
beforeEach(() => {
  machine = new TestMachine(RULES);
});
afterEach(() => machine.stop());

const run = (...args: string[]) => machine.result(machine.menisk("run", ...args));
const sh = (script: string) => ["--", SH, "-c", script];
const alive = (pids: number[]) => pids.filter((pid) => startTimes(pids).has(pid));

/**
 * A command of bun, which writes its pid and that of what it started, then waits: pids as the system tells them.
 * What it started is detached, out of the process group, so only the container of Menisk can reach it.
 */
const logging = (levels = 2) =>
  bun(
    `const log = process.env.LOG;
     require("node:fs").appendFileSync(log, process.pid + "\\n");
     ${levels > 1 ? `Bun.spawn(${JSON.stringify(bun(`require("node:fs").appendFileSync(process.env.LOG, process.pid + "\\n"); ${WAIT}`))}, { stdout: "ignore", stderr: "ignore", detached: true });` : ""}
     ${WAIT}`,
  );

describe("what passes through", () => {
  test("the input, the two outputs and the exit code", async () => {
    const child = machine.start([...MENISK, "run", ...sh("cat; echo problem >&2; exit 7")], {
      input: "hello",
    });
    expect(await machine.result(child)).toEqual({ output: "hello", errors: "problem\n", code: 7 });
  });

  // `menisk run` leaves as soon as its command has ended: on Windows a command that the wrapper does not wait for
  // properly is never seen to end, and the run stays for the whole limit of the test.
  test("a short command returns promptly, with its output", async () => {
    const begin = Date.now();
    const result = await run("--", ...bun('console.log("done")'));
    expect({ code: result.code, output: result.output }).toEqual({ code: 0, output: "done\n" });
    expect(Date.now() - begin).toBeLessThan(RETURNS_WITHIN);
  });

  // 137 is the word of a shell for a kill: Windows has no such status.
  test.skipIf(onWindows)("the code of a command killed by a signal", async () => {
    expect((await run(...sh("kill -9 $$"))).code).toBe(137);
  });

  // A program that is missing is the spawn's own error, with no `nice` in front of it to say it as a status:
  // `menisk run` says it in one line and gives the status a shell gives (127), on every system. A command that
  // ends with 127 by itself keeps it.
  test("a program that does not exist: its name in one line, and 127", async () => {
    const { output, errors, code } = await run("--", "no-such-command");
    expect({ code, output, lines: errors.trimEnd().split("\n").length }).toEqual({
      code: 127,
      output: "",
      lines: 1,
    });
    expect(errors).toContain("no-such-command");
    expect((await run(...sh("exit 127"))).code).toBe(127);
  });

  test("the environment of the caller, not the .env of the folder", async () => {
    writeFileSync(join(machine.repository, ".env"), "SECRET=leaked");
    const { output } = await run(...sh("echo [$SECRET] $VITEST_MAX_FORKS"));
    expect(output).toBe(`[] ${readCapacity().workers}\n`);
  });
});

// The jest of the test is a shell script, which Windows does not run by its name.
test.skipIf(onWindows)("jest is told the workers this Mac allows", async () => {
  const jest = join(machine.repository, "jest");
  writeFileSync(jest, '#!/bin/sh\necho "$@"\n', { mode: 0o755 });
  expect((await run("--", jest, "a.test.ts")).output).toBe(
    `a.test.ts --maxWorkers=${readCapacity().workers}\n`,
  );
});

describe("what stops a job", () => {
  test("the time limit gives 124", async () => {
    const { code, errors } = await run("--timeout", "0.01", ...sh("sleep 60"));
    expect(code).toBe(124);
    expect(errors).toContain("stopped after 0min");
  });

  // Known to fail on Windows: no job object holds the tree yet (stage 2 of the Windows plan), so what the
  // command started outlives a wrapper that is ended. It is run there, and must fail until that is built.
  test.failingIf(onWindows)("stopping the wrapper stops the whole tree", async () => {
    const script = "sleep 60 & echo $! >> $LOG; sh -c 'echo $$ >> $LOG; sleep 60; true' & wait";
    const wrapper = machine.menisk("run", ...sh(script));
    const pids = await until(() => machine.logged().length === 2 && machine.logged().map(Number));
    expect(alive(pids)).toEqual(pids);
    wrapper.kill("SIGTERM");
    expect(await wrapper.exited).toBe(143);
    expect(alive(pids)).toEqual([]);
  });

  test("a refused command does not run, unless the caller may", async () => {
    const refused = await run(...sh("echo suite"));
    expect(refused).toEqual({ output: "", errors: "menisk: refused, reason\n", code: 2 });
    expect(await run("--allow-refused", ...sh("echo suite"))).toEqual({
      output: "suite\n",
      errors: "",
      code: 0,
    });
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
    // Why it waits is the pressure of the machine this runs on, or the 1000 GB that run: a reason of the queue,
    // whichever it is, with the words that say it (the reasons themselves are tested with the rule).
    const line = new TextDecoder().decode((await reader.read()).value);
    const [, why] =
      /^menisk: waiting, place 1 of 1 in the large jobs, needs about [\d.]+GB, (.+)\n$/.exec(
        line,
      ) ?? [];
    expect(everyClauseShape()).toContain(shapeOf(why ?? ""));
    const large = async () => (await machine.status()).lanes.find((one) => one.lane === "large");
    expect(await large()).toMatchObject({
      running: [{ estimate: 1000, folder: expect.stringContaining("repository") }],
      waiting: [{ estimate: 2 }],
    });
    waiter.kill("SIGTERM");
    expect(await waiter.exited).toBe(143);
    expect((await large())?.waiting).toEqual([]);
  });

  test("a wrapper killed outright takes its command with it, and frees the place at once", async () => {
    const holder = machine.menisk("run", "--cost", "1000", "--", ...logging(1));
    const [command = 0] = await until(() => machine.logged().length === 1 && machine.logged());
    const large = async () => (await machine.status()).lanes.find((one) => one.lane === "large");
    // The memory of the command is told once its place is recorded.
    while (!(await large())?.running[0]?.used) await Bun.sleep(50);
    holder.kill("SIGKILL");
    await holder.exited;
    await until(() => !alive([Number(command)]).length);
    expect((await run("--cost", "1000", ...sh("true"))).code).toBe(0);
    expect(await large()).toMatchObject({ running: [], waiting: [] });
  });

  test("a command at its time limit is stopped with what it started, and the next job starts", async () => {
    const holder = machine.menisk("run", "--cost", "1000", "--timeout", "0.05", "--", ...logging());
    const pids = await until(() => machine.logged().length === 2 && machine.logged().map(Number));
    expect((await machine.result(holder)).code).toBe(124);
    expect(alive(pids)).toEqual([]);
    expect((await run("--cost", "1000", ...sh("true"))).code).toBe(0);
  });
});

describe.skipIf(!HAS_TERMINAL_TOOL)("the place of a job run from a terminal", () => {
  /** The wrapper is the first line of what the terminal program says. */
  const wrapperOf = async (child: ReturnType<TestMachine["startTyped"]>) => {
    const reader = child.stdout.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    return Number(first.split("\n")[0]);
  };

  test("a wrapper killed outright leaves its place to the command it started", async () => {
    const holder = machine.inTerminal(
      "run",
      "--cost",
      "1000",
      // The terminal hangs up when its program dies; this command lives on.
      ...sh("trap '' HUP; echo $$ >> $LOG; exec sleep 60"),
    );
    const wrapper = await wrapperOf(holder);
    const [orphan = 0] = await until(() => machine.logged().length === 1 && machine.logged());
    const large = async () => (await machine.status()).lanes.find((one) => one.lane === "large");
    while (!(await large())?.running[0]?.used) await Bun.sleep(50);
    expect(machine.rows("select * from job_container")).toEqual([]);
    process.kill(wrapper, "SIGKILL");
    await holder.exited;
    expect(await large()).toMatchObject({ running: [{ estimate: 1000 }] });
    process.kill(Number(orphan), "SIGKILL");
    expect((await run("--cost", "1000", ...sh("true"))).code).toBe(0);
    expect(await large()).toMatchObject({ running: [], waiting: [] });
  });
});

describe("a job inside a job", () => {
  const inside = (...args: string[]) => [...MENISK, "run", "--cost", "1000", ...args];

  test("runs at once in the place of its parent, at every depth", async () => {
    const nested = inside("--", ...inside(...sh("echo in >> $LOG; exit 6")));
    const { code, errors } = await run("--cost", "1000", "--timeout", "0.5", "--", ...nested);
    expect({ code, errors }).toEqual({ code: 6, errors: "" });
    expect(machine.logged()).toEqual(["in"]);
    const { lanes } = await machine.status();
    expect(lanes.flatMap((lane) => [...lane.running, ...lane.waiting])).toEqual([]);
  });

  test("does not free the place of its parent", async () => {
    const command = onWindows
      ? bun(
          `Bun.spawnSync(${JSON.stringify([...MENISK, "run", "--", process.execPath, "-e", ""])}, { stdout: "ignore", stderr: "ignore" });
           require("node:fs").appendFileSync(process.env.LOG, "after\\n");
           ${WAIT}`,
        )
      : [SH, "-c", `"$0" run -- true; echo after >> $LOG; sleep 60`, MAIN];
    machine.menisk("run", "--cost", "1000", "--", ...command);
    await until(() => machine.logged().length === 1);
    const { lanes } = await machine.status();
    expect(lanes.map((lane) => lane.running.length)).toEqual([0, 1]);
  });

  test("keeps the refusals and the time limit", async () => {
    expect((await run("--", ...MENISK, "run", "--", "suite")).code).toBe(2);
    expect((await run("--", ...inside("--timeout", "0.01", ...sh("sleep 60")))).code).toBe(124);
  });

  test("does not wait for the same check, which may be its parent", async () => {
    const check = ["bun", "check.js"];
    const parent = [...MENISK, "run", "--timeout", "0.5", "--", ...check];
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
    expect(told).toContain("waiting, place 1 of 1 in the large jobs");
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
    expect(await explained(...hold(200))).toMatch(
      /memory: about 0\.[2-4]GB, the highest of its last/,
    );
    expect(await explained(...hold(300))).toContain("memory: about 4.0GB, from its rule");
  });

  test("a job stopped on request teaches nothing", async () => {
    for (let pass = 1; pass <= 3; pass++) {
      const stopped = machine.menisk("run", ...sh("echo start >> $LOG; sleep 60"));
      await until(() => machine.logged().length === pass);
      stopped.kill("SIGTERM");
      await stopped.exited;
    }
    expect(await explained(SH, "-c", "echo start >> $LOG; sleep 60")).toContain(
      "memory: about 4.0GB, from its rule",
    );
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

  // A file with no right to read it is a POSIX mode: Windows reads it as its owner.
  test.skipIf(!POSIX_MODES)(
    "a file that cannot be read does not stop the check, whose pass is not kept",
    async () => {
      writeFileSync(join(machine.repository, "secret.txt"), "", { mode: 0 });
      for (let pass = 1; pass <= 2; pass++) {
        expect(await run(...check())).toEqual({ output: "", errors: "", code: 0 });
        expect(machine.logged()).toHaveLength(pass);
      }
    },
  );

  describe("a git that is slow, or answers nothing", () => {
    const blind = (...args: string[]) =>
      machine.result(machine.start([...MENISK, "run", ...args], { env: machine.shimmedGit() }));
    const queue = <T>(read: (store: QueueStore) => T) => {
      const store = new QueueStore(join(machine.home, ".menisk", "queue.db"), simulatedProcess());
      const answer = inAct(store, () => read(store));
      store.close();
      return answer;
    };
    const noQueuedJob = () => queue((store) => store.jobs());

    test("a kept pass counts its wait from the first reading of the files", async () => {
      await run(...check());
      writeFileSync(`${machine.log}.slow`, "");
      const kept = await blind(...check());
      expect(kept.errors).toContain("already passed on this content");
      const [row] = queue((store) => store.finishedSince(0)).filter(
        (one) => one.outcome === "kept",
      );
      // Two readings of a second each: the time of the queue is none of them.
      expect(row?.waited.wall).toBeLessThan(SLOW_GIT / 2);
    });

    test("a run that passes frees its place, and keeps no pass", async () => {
      writeFileSync(`${machine.log}.arm`, "");
      const passed = await blind(...check());
      expect(passed.code).toBe(0);
      expect(passed.errors).not.toContain("has not recorded");
      expect(noQueuedJob()).toEqual([]);
      for (const file of ["arm", "blind"]) rmSync(`${machine.log}.${file}`);
      await run(...check());
      expect(machine.logged()).toHaveLength(2);
    });
  });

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

  test("a second caller whose files changed while it waited runs on them, and keeps their pass", async () => {
    // The first run is in another worktree at the same commit: the same key, and its own end writes the pass.
    const elsewhere = join(machine.home, "elsewhere");
    runGit(machine.repository, "worktree", "add", "--detach", "-q", elsewhere);
    const first = machine.result(machine.meniskIn(elsewhere, "run", ...check("wait")));
    await until(() => machine.logged().length === 1);
    const second = machine.menisk("run", ...check("wait"));
    let told = "";
    const reading = (async () => {
      for await (const chunk of second.stderr) told += new TextDecoder().decode(chunk);
    })();
    await until(() => told.includes("already in the queue for this content"));
    writeFileSync(join(machine.repository, "file.txt"), "two");
    writeFileSync(`${machine.log}.gate`, "");
    expect([(await first).code, await second.exited]).toEqual([0, 0]);
    await reading;
    expect(told).toContain("the files changed since the pass was found");
    expect(told).not.toContain("already passed");
    expect(machine.logged()).toHaveLength(2);
    // Its pass is for the files it ran on: a third caller on them is kept.
    const third = await run(...check("wait"));
    expect(third.errors).toContain("already passed on this content");
    expect(machine.logged()).toHaveLength(2);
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
    expect(await told("status")).toContain("No new job can start: ");
  });

  test("status and explain say when only the general rules apply", async () => {
    const notice = "Only the general rules apply";
    expect(await told("status")).not.toContain(notice);
    expect(await told("explain", "--", "true")).not.toContain(notice);
    rmSync(file());
    expect(await told("status")).toContain(notice);
    expect(await told("explain", "--", "true")).toContain(notice);
    expect(stringAt(parseJson(await told("status", "--json")), "notice")).toContain(notice);
  });
});
