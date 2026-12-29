import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLimits } from "../../src/adapters/machine.ts";
import { startTimes } from "../../src/adapters/processes.ts";
import { system } from "../../src/adapters/system.ts";
import { EXIT_CODES } from "../../src/domain/exit-codes.ts";
import { JOB_VARIABLE, RUN_VARIABLE } from "../../src/domain/queue.ts";
import { readyScript } from "../ready-script.ts";
import { until, within } from "../until.ts";
import { writtenLines } from "../written.ts";
import { MAIN, TestMachine, untilThere } from "./machine.ts";

/** GB no machine has: such a job runs alone in its lane, and those behind it wait. */
const ALL = "1000";

let machine: TestMachine;
let folder: string;
beforeEach(() => {
  machine = new TestMachine();
  folder = join(machine.home, ".menisk");
});
afterEach(async () => {
  if (existsSync(folder)) chmodSync(folder, 0o700);
  await machine.stop();
});

/** A command that says when it starts and when it ends, and takes long enough for another to overlap it. */
const span = (name: string) => [
  "/bin/sh",
  "-c",
  `echo start ${name} >> $LOG; sleep 0.3; echo end ${name} >> $LOG`,
];
/** A command that says it started, and ends once the gate of its name is opened; `first` is run before that. */
const gated = (name: string, first = "") => [
  "/bin/sh",
  "-c",
  `${first}echo start ${name} >> $LOG; ${untilThere(`$LOG.${name}`)}; echo end ${name} >> $LOG`,
];
const open = (name: string) => writeFileSync(`${machine.log}.${name}`, "");
const logged = (line: string) => until(() => machine.logged().includes(line));
const started = (name: string) => logged(`start ${name}`);
const run = (command: string[], ...options: string[]) =>
  machine.menisk("run", ...options, "--", ...command);
/** A command that runs `script` with `menisk` as its `$0`, for the jobs it starts inside itself. */
const nesting = (script: string, ...options: string[]) =>
  run(["/bin/sh", "-c", script, MAIN], ...options);
/** A command whose line holds a value to hide, so that naming it needs the key. */
const secret = (command: string[]) => ["env", "NODE_ENV=fake", ...command];
const SAYS_NESTED = "/bin/echo nested";
/** Says `name` started, then starts `inner` as a job inside it once `go` is opened; `options` are for both. */
const nestsOnGo = (name: string, options: string[] = [], inner = SAYS_NESTED) =>
  nesting(
    `echo start ${name} >> $LOG; ${untilThere("$LOG.go")}; "$0" run ${options.join(" ")} -- ${inner}`,
    ...options,
  );

/** The queue as a first job makes it. */
async function makeQueue() {
  expect((await machine.result(run(["/bin/echo"]))).code).toBe(0);
}
function repair() {
  for (const name of readdirSync(folder))
    if (name.startsWith("queue.db")) rmSync(join(folder, name));
}

/** What a program that still runs has said on its error stream, as it comes, and all of it once it has ended. */
function listen(child: ReturnType<typeof run>) {
  let text = "";
  const all = (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of child.stderr) text += decoder.decode(chunk, { stream: true });
    return text;
  })();
  return { all, says: (words: string) => until(() => text.includes(words)) };
}

/** The most of these commands that ran at one time, from what they wrote. */
function mostAtOnce(names: string[]): number {
  let running = 0;
  let most = 0;
  for (const line of machine.logged()) {
    const [event, name] = line.split(" ");
    if (!name || !names.includes(name)) continue;
    running += event === "start" ? 1 : -1;
    most = Math.max(most, running);
  }
  return most;
}

const THREE = ["a", "b", "c"];
const FOUR = [...THREE, "d"];
const WAITS = "so it waits for the command beside the queue";
const BESIDE = "so the command runs beside the queue";
/** Milliseconds a nested job has to end once it is let go: far under the limit of its parent. */
const NESTED_BOUND = 15_000;
/** Every one of the three ran to its end, and never two of them at once. */
async function oneAtATime(children: ReturnType<typeof run>[]) {
  const ended = await Promise.all(children.map((child) => machine.result(child)));
  expect(ended.map(({ code }) => code)).toEqual([0, 0, 0]);
  const ends = machine.logged().filter((line) => THREE.includes(line.replace("end ", "")));
  expect(ends.sort()).toEqual(THREE.map((name) => `end ${name}`));
  expect(mostAtOnce(THREE)).toBe(1);
}

describe("a queue that is lost", () => {
  test("while three jobs wait: they run one at a time, and every one runs", async () => {
    const holder = run(gated("holder"), "--cost", ALL);
    await started("holder");
    const waiting = THREE.map((name) => run(span(name), "--cost", ALL));
    await until(() => machine.rows<{ n: number }>("select count(*) as n from job")[0]?.n === 4);
    machine.damageQueue();
    await oneAtATime(waiting);
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });

  test("before three jobs arrive, with nothing running: they run one at a time", async () => {
    await makeQueue();
    machine.damageQueue();
    await oneAtATime(THREE.map((name) => run(span(name))));
  });

  test("put right while two wait: both go back into it, and neither starts beside", async () => {
    await makeQueue();
    machine.damageQueue();
    const holder = run(gated("holder"));
    await started("holder");
    const waiters = ["a", "b"].map((name) => {
      const child = run(span(name));
      return { child, errors: listen(child) };
    });
    await Promise.all(waiters.map(({ errors }) => errors.says(WAITS)));
    repair();
    // From here the place is free: a waiter that asked for it before the queue would start beside.
    open("holder");
    for (const { child, errors } of waiters) {
      expect(await child.exited).toBe(0);
      expect(await errors.all).not.toContain(BESIDE);
    }
    expect((await machine.result(holder)).code).toBe(0);
  });

  test("whose holder is killed: the one that waits for it starts", async () => {
    await makeQueue();
    machine.damageQueue();
    const holder = run(gated("holder"));
    await started("holder");
    const next = run(span("a"));
    await listen(next).says(WAITS);
    holder.kill("SIGKILL");
    expect(await next.exited).toBe(0);
    expect(machine.logged()).toContain("end a");
  });

  test("a stop ends the wait, and its command never starts", async () => {
    await makeQueue();
    machine.damageQueue();
    const holder = run(gated("holder"));
    await started("holder");
    const waiter = run(span("a"));
    await listen(waiter).says(WAITS);
    waiter.kill("SIGTERM");
    expect(await waiter.exited).toBe(143);
    expect(machine.logged()).not.toContain("start a");
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });

  test("a daemon left by the command beside it, once the queue is put right: its jobs go through the queue", async () => {
    await makeQueue();
    machine.damageQueue();
    const left = await machine.result(
      nesting(
        `{ ${untilThere("$LOG.go")}; for n in ${FOUR.join(" ")}; do "$0" run --cost ${ALL} -- /bin/sh -c "echo start $n >> $LOG; sleep 0.3; echo end $n >> $LOG" & done; wait; } >/dev/null 2>&1 &`,
      ),
    );
    expect(left.code).toBe(0);
    repair();
    open("go");
    await until(() => FOUR.every((name) => machine.logged().includes(`end ${name}`)));
    expect(mostAtOnce(FOUR)).toBe(1);
  });

  test("a mark left by a job that is gone: its jobs run one at a time, as any other", async () => {
    await makeQueue();
    machine.damageQueue();
    await oneAtATime(
      THREE.map((name) =>
        machine.start([MAIN, "run", "--", ...span(name)], { env: { MENISK_JOB: "123" } }),
      ),
    );
  });

  test("a job inside the command beside it starts at once, though the queue put right has no room", async () => {
    await makeQueue();
    machine.damageQueue();
    const outer = nestsOnGo("outer", ["--cost", ALL]);
    await started("outer");
    repair();
    const holder = run(gated("holder"), "--cost", ALL);
    await started("holder");
    open("go");
    const { output, code } = await machine.result(outer);
    expect([output, code]).toEqual(["nested\n", 0]);
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });

  test("a job inside a job of the queue starts while its parent runs, beside another command", async () => {
    const parent = nestsOnGo("parent");
    await started("parent");
    machine.damageQueue();
    const holder = run(gated("holder"));
    await started("holder");
    open("go");
    expect(await within(() => parent.exitCode !== null, NESTED_BOUND)).toBe(true);
    expect(await new Response(parent.stdout).text()).toBe("nested\n");
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });

  test("put right in place while one runs beside: its row goes, it is no job of the queue, and the job behind it starts", async () => {
    await makeQueue();
    const holder = run(gated("holder"), "--cost", ALL);
    await started("holder");
    // It says the row its variables name: none, though it had one while it waited.
    const saysRow = `echo "row \${${JOB_VARIABLE}:-none}" >> $LOG; `;
    const beside = run(gated("beside", saysRow), "--cost", ALL);
    await until(() => machine.rows("select id from job").length === 2);
    const mend = machine.damageQueue();
    await started("beside");
    expect(machine.logged()).toContain("row none");
    mend();
    const behind = run(span("a"), "--cost", ALL);
    open("holder");
    await started("a");
    expect(machine.logged()).not.toContain("end beside");
    open("beside");
    expect(await Promise.all([holder.exited, beside.exited, behind.exited])).toEqual([0, 0, 0]);
  });

  test("nothing of the command beside is written in a queue made anew while it runs", async () => {
    await makeQueue();
    machine.damageQueue();
    const { wrapper: beside, measured } = machine.underWatch("--", ...gated("beside"));
    await started("beside");
    repair();
    await makeQueue();
    const kept = () => [machine.rows("select * from run"), machine.rows("select * from history")];
    const before = kept();
    // Its end has a peak to teach: only that the queue is not told keeps it out.
    await measured();
    open("beside");
    expect((await machine.result(beside)).code).toBe(0);
    expect(kept()).toEqual(before);
  });

  test("a job inside a job keeps the marks of its parent", async () => {
    const says = `echo "$${JOB_VARIABLE} $${RUN_VARIABLE}"`;
    const { output } = await machine.result(nesting(`${says}; "$0" run -- /bin/sh -c '${says}'`));
    const [outer, inner] = output.trimEnd().split("\n");
    expect(inner).toBe(outer);
  });

  test("the marks: a started job says its row and its run, a command beside its run and what it inherited", async () => {
    const marks = ["/bin/sh", "-c", `echo "$${JOB_VARIABLE} $${RUN_VARIABLE}"`];
    const said = async (env: Record<string, string> = {}) =>
      (await machine.result(machine.start([MAIN, "run", "--", ...marks], { env }))).output;
    expect(await said()).toMatch(/^\d+ \d+@\S.*\n$/);
    machine.damageQueue();
    expect(await said()).toMatch(/^ \d+@\S.*\n$/);
    // A 0.9.0 job around it: what it says of itself reaches its grandchildren.
    expect(await said({ [JOB_VARIABLE]: "5" })).toMatch(/^5 \d+@\S.*\n$/);
  });

  test("the command beside gets the worker limits", async () => {
    await makeQueue();
    machine.damageQueue();
    const { output } = await machine.result(run(["/bin/sh", "-c", 'echo "$VITEST_MAX_FORKS"']));
    expect(output).toBe(`${readLimits().workers}\n`);
  });

  test("the memory watch stops the command beside", async () => {
    await makeQueue();
    machine.damageQueue();
    const preload = join(import.meta.dir, "runaway-machine.ts");
    const { errors, code } = await machine.result(
      machine.start([
        process.execPath,
        "--preload",
        preload,
        MAIN,
        "run",
        "--",
        "/bin/sleep",
        "60",
      ]),
    );
    expect(errors).toContain("with the memory under pressure");
    expect(code).toBe(EXIT_CODES.runaway);
  });

  test("the guard of the command beside does not hold its place, and ends it with its `menisk run`", async () => {
    await makeQueue();
    machine.damageQueue();
    const script = readyScript({
      setUp: "trap '' TERM",
      say: "echo $$ > $LOG.pid",
      goesOn: "exec sleep 60",
    });
    const holder = run(["/bin/sh", "-c", script]);
    const pid = Number(await until(() => writtenLines(`${machine.log}.pid`)[0]));
    const place = system.placeBeside(machine.home);
    expect(place.take()).toBe("held");
    holder.kill("SIGKILL");
    await holder.exited;
    expect(place.take()).toBe("taken");
    // Still alive as the place is taken: the guard gives it its grace.
    expect(startTimes([pid]).has(pid)).toBe(true);
    await until(() => !startTimes([pid]).has(pid));
  });
});

describe.skipIf(process.getuid?.() === 0)("a folder that nothing can be written in", () => {
  test("made so while a job runs: those that arrive run one at a time beside it", async () => {
    const holder = run(gated("holder"));
    await started("holder");
    chmodSync(folder, 0o500);
    await oneAtATime(THREE.map((name) => run(span(name))));
    expect(machine.logged()).not.toContain("end holder");
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });

  test("with no key: the jobs whose key cannot be made run one at a time", async () => {
    chmodSync(folder, 0o500);
    await oneAtATime(THREE.map((name) => run(secret(span(name)))));
  });

  test("with no key: a stop ends the wait to name a command, which never starts", async () => {
    chmodSync(folder, 0o500);
    const holder = run(secret(gated("holder")));
    await started("holder");
    const waiter = run(secret(span("a")));
    await listen(waiter).says(WAITS);
    waiter.kill("SIGTERM");
    expect(await waiter.exited).toBe(EXIT_CODES.stopped);
    expect(machine.logged()).not.toContain("start a");
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });

  test("with no key: a job inside a job is named at once, though another command holds the place", async () => {
    await makeQueue();
    const parent = nestsOnGo("parent", [], secret([SAYS_NESTED]).join(" "));
    await started("parent");
    // The line of the parent holds the value too, so it made the key: without one the job inside cannot be named.
    rmSync(join(folder, "digest.key"));
    chmodSync(folder, 0o500);
    const holder = run(gated("holder"));
    await started("holder");
    open("go");
    expect(await within(() => parent.exitCode !== null, NESTED_BOUND)).toBe(true);
    expect(await new Response(parent.stdout).text()).toBe("nested\n");
    open("holder");
    expect((await machine.result(holder)).code).toBe(0);
  });
});

test("a folder that is not there and cannot be made: they run one at a time", async () => {
  rmSync(folder, { recursive: true, force: true });
  symlinkSync(join(machine.home, "unplugged", "menisk"), folder);
  await oneAtATime(THREE.map((name) => run(span(name))));
});

describe.skipIf(process.getuid?.() === 0)("a home that nothing can be written in", () => {
  /** A home of its own, empty and closed to writes: what an agent sandboxed since its first use has. */
  let closed: string;
  beforeEach(() => {
    closed = mkdtempSync(join(tmpdir(), "menisk-closed-"));
    chmodSync(closed, 0o500);
  });
  afterEach(() => {
    chmodSync(closed, 0o700);
    rmSync(closed, { recursive: true });
  });

  test("with no queue yet: they run one at a time", async () => {
    await oneAtATime(
      THREE.map((name) =>
        machine.start([process.execPath, "--no-env-file", MAIN, "run", "--", ...span(name)], {
          env: { HOME: closed },
        }),
      ),
    );
    expect(readdirSync(closed)).toEqual([]);
  });
});

test("a system that cannot be read starts at once, though the place is held", async () => {
  expect(system.placeBeside(machine.home).take()).toBe("taken");
  const unsupported = join(import.meta.dir, "unsupported-system.ts");
  const { output, code } = await machine.result(
    machine.start([
      process.execPath,
      "--preload",
      unsupported,
      MAIN,
      "run",
      "--",
      "/bin/echo",
      "x",
    ]),
  );
  expect([output, code]).toEqual(["x\n", 0]);
});
